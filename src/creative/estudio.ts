import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Project, ProjectBrandKit } from '../db/schema';
import { alFormatoDeLaRed, componer, type TextosDePieza } from './compose';
import { imagenBaseDe, type PiezaGenerada } from './engine';
import { MODELO_IMAGEN } from './gemini';
import { subirImagen } from './media';
import { guardarLote } from './repo';
import { elegirFormato, type FormatoSpec, type RedSlug } from './specs';
import { PLANTILLAS, plantillaPara as plantillaBase, type Plantilla } from './plantillas';

/**
 * EL ESTUDIO (Luis, 15-dic: "una bestia para todo"). Formatos que el motor de
 * una sola imagen no cubría: carrusel, historia, anuncio con variantes A/B,
 * cartel de evento, ficha de producto o propiedad y láminas de presentación.
 * Todo en capas: imagen limpia (Grok) + texto de Gossip encima, editable.
 */
export type TipoEstudio = 'carrusel' | 'historia' | 'anuncio' | 'cartel' | 'ficha' | 'presentacion';

export interface Lamina {
  titular: string;
  subtitulo?: string | null;
  cta?: string | null;
  /** Qué se ve en la foto de esta lámina (si no, se usa el tema). */
  escena?: string | null;
}

export interface PedidoEstudio {
  project: Project;
  kit: ProjectBrandKit | null;
  tipo: TipoEstudio;
  red: RedSlug;
  tema: string;
  laminas?: Lamina[];
  titular?: string | null;
  subtitulo?: string | null;
  cta?: string | null;
  /** Anuncio: los textos a probar (A, B, C) sobre la misma imagen. */
  variantes?: Lamina[];
  /** Ficha / cartel: datos cortos (precio, fecha, lugar, m², recámaras…). */
  datos?: string[];
  /** Forzar una plantilla de diseño (si no, se elige por tipo y red). */
  plantilla?: import('./plantillas').Plantilla | null;
}

export const PRESENTACION: FormatoSpec = {
  id: 'presentacion-169',
  label: 'Presentación 16:9',
  red: 'linkedin',
  tipo: 'imagen',
  ratio: '16:9',
  ancho: 1920,
  alto: 1080,
  archivos: ['png', 'jpg'],
  zonaSegura: { arriba: 0.06, abajo: 0.08, lados: 0.06 },
  fuente: 'Criterio de la casa (lámina de presentación 1920×1080).',
  leidoEl: '2026-12-15',
};

function formatoPara(tipo: TipoEstudio, red: RedSlug): FormatoSpec {
  if (tipo === 'presentacion') return PRESENTACION;
  if (tipo === 'carrusel') return elegirFormato(red, 'carrusel');
  if (tipo === 'historia') return elegirFormato(red, 'historia');
  return elegirFormato(red, null);
}

const SERIE =
  'Es parte de una SERIE coherente: misma luz, misma paleta, mismo estilo fotográfico y mismo encuadre de cámara que las demás láminas. Foto real, limpia, sin texto.';

async function armar(
  pedido: PedidoEstudio,
  formato: FormatoSpec,
  escena: string,
  textos: TextosDePieza,
  angulo: string,
  base?: { buf: Buffer; prompt: string },
): Promise<PiezaGenerada & { _base: { buf: Buffer; prompt: string } }> {
  const b =
    base ??
    (await imagenBaseDe({
      project: pedido.project,
      kit: pedido.kit,
      formato,
      brief: escena,
      opcion: { angulo, direccion: pedido.tipo === 'carrusel' || pedido.tipo === 'presentacion' ? SERIE : 'Foto real, limpia, sin texto.' },
    }));
  const { calificar, titularQueCumple } = await import('./reglas-diseno');
  let compuesta = await componer({ baseBuf: b.buf, formato, kit: pedido.kit, textos });
  let calidad = calificar(compuesta.medidas, textos, pedido.tipo);
  // Si el titular rompe la regla de largo, se corrige antes de enseñarla.
  if (!calidad.cumple && titularQueCumple(textos.titular) !== textos.titular) {
    textos = { ...textos, titular: titularQueCumple(textos.titular) };
    compuesta = await componer({ baseBuf: b.buf, formato, kit: pedido.kit, textos });
    calidad = calificar(compuesta.medidas, textos, pedido.tipo);
  }
  const final = await alFormatoDeLaRed(compuesta.buf, formato);
  const url = await subirImagen(final.buf, final.ext);
  const baseFinal = await alFormatoDeLaRed(b.buf, formato);
  const baseUrl = await subirImagen(baseFinal.buf, baseFinal.ext).catch(() => null);
  return {
    angulo,
    url,
    ancho: compuesta.ancho,
    alto: compuesta.alto,
    motor: 'sharp',
    modelo: MODELO_IMAGEN,
    prompt: b.prompt,
    nota: null,
    capas: baseUrl ? { ...textos, base: baseUrl, titular: textos.titular ?? null, cta: textos.cta ?? null } : null,
    calidad,
    _base: b,
  };
}

export async function hacerEnEstudio(pedido: PedidoEstudio) {
  const formato = formatoPara(pedido.tipo, pedido.red);
  // Lo que este proyecto ya tiró (2+ veces, ninguna aprobada) no se propone solo.
  // Si la persona la pide por nombre (pedido.plantilla), se respeta.
  const vetadas = await import('../autonomia/gustos')
    .then(async (m) => m.plantillasVetadas(await m.gustosDelProyecto(pedido.project.id)))
    .catch(() => new Set<string>());
  const plantillaPara = (...a: Parameters<typeof plantillaBase>): Plantilla => {
    const elegida = plantillaBase(...a);
    if (!vetadas.has(elegida)) return elegida;
    return (PLANTILLAS as readonly Plantilla[]).find((x) => !vetadas.has(x) && x !== 'dato' && x !== 'cita') ?? elegida;
  };
  const loteId = randomUUID();
  const piezas: PiezaGenerada[] = [];
  const fallos: Array<{ angulo: string; motivo: string }> = [];
  const t = (x?: string | null) => (x ? x.trim() : null);

  if (pedido.tipo === 'carrusel' || pedido.tipo === 'presentacion') {
    const laminas = (pedido.laminas?.length ? pedido.laminas : [{ titular: pedido.titular ?? pedido.tema, subtitulo: pedido.subtitulo, cta: pedido.cta }]).slice(
      0,
      pedido.tipo === 'carrusel' ? 10 : 12,
    );
    const total = laminas.length;
    const r = await Promise.allSettled(
      laminas.map((l, i) => {
        const primera = i === 0;
        const ultima = i === total - 1 && total > 1;
        return armar(
          pedido,
          formato,
          // Sin "Lámina n de N" en la escena: Grok lo pintaba dentro de la foto.
          `${l.escena ?? l.titular}. Contexto: ${pedido.tema}`,
          {
            titular: t(l.titular),
            subtitulo: t(l.subtitulo),
            cta: ultima ? t(l.cta ?? pedido.cta) : null,
            posicion: primera ? 'centro' : pedido.tipo === 'presentacion' ? 'arriba' : 'abajo',
            tamano: primera ? 'grande' : 'normal',
            alineacion: primera ? 'centro' : 'izquierda',
            logo: primera || ultima,
            etiqueta: total > 1 ? `${i + 1}/${total}` : null,
            plantilla: pedido.plantilla ?? plantillaPara(pedido.tipo, formato, i, total),
          },
          `${pedido.tipo === 'carrusel' ? 'Lámina' : 'Diapositiva'} ${i + 1} de ${total} · ${l.titular}`.slice(0, 120),
        );
      }),
    );
    r.forEach((x, i) =>
      x.status === 'fulfilled'
        ? piezas.push(x.value)
        : fallos.push({ angulo: `Lámina ${i + 1}`, motivo: x.reason instanceof Error ? x.reason.message : 'No salió.' }),
    );
  } else if (pedido.tipo === 'anuncio') {
    // Una sola imagen, varias versiones del texto: así la prueba A/B mide el
    // mensaje y no la foto.
    const variantes = (pedido.variantes?.length ? pedido.variantes : [{ titular: pedido.titular ?? pedido.tema, subtitulo: pedido.subtitulo, cta: pedido.cta }]).slice(0, 4);
    const letras = ['A', 'B', 'C', 'D'];
    const primera = await armar(
      pedido,
      formato,
      pedido.tema,
      { titular: t(variantes[0]!.titular), subtitulo: t(variantes[0]!.subtitulo), cta: t(variantes[0]!.cta ?? pedido.cta), etiqueta: variantes.length > 1 ? 'A' : null, plantilla: pedido.plantilla ?? plantillaPara('anuncio', formato), datos: pedido.datos ?? null },
      `Versión A · ${variantes[0]!.titular}`.slice(0, 120),
    );
    piezas.push(primera);
    for (const [i, v] of variantes.slice(1).entries()) {
      try {
        piezas.push(
          await armar(
            pedido,
            formato,
            pedido.tema,
            { titular: t(v.titular), subtitulo: t(v.subtitulo), cta: t(v.cta ?? pedido.cta), etiqueta: letras[i + 1], plantilla: pedido.plantilla ?? plantillaPara('anuncio', formato), datos: pedido.datos ?? null },
            `Versión ${letras[i + 1]} · ${v.titular}`.slice(0, 120),
            primera._base,
          ),
        );
      } catch (e) {
        fallos.push({ angulo: `Versión ${letras[i + 1]}`, motivo: e instanceof Error ? e.message : 'No salió.' });
      }
    }
  } else {
    // historia, cartel, ficha: una pieza fuerte, con su acomodo.
    const datosLista = (pedido.datos ?? []).filter(Boolean).slice(0, 4);
    const plantillaUna = pedido.plantilla ?? plantillaPara(pedido.tipo === 'historia' ? null : pedido.tipo, formato);
    const estilo: TextosDePieza =
      pedido.tipo === 'historia'
        ? { posicion: 'centro', tamano: 'grande', alineacion: 'centro' }
        : pedido.tipo === 'cartel'
          ? // "EVENTO" solo en el cartel clásico; un dato o una cita no son eventos.
            { posicion: 'centro', tamano: 'grande', alineacion: 'centro', etiqueta: plantillaUna === 'dato' || plantillaUna === 'cita' ? null : 'EVENTO' }
          : { posicion: 'abajo', tamano: 'normal', alineacion: 'izquierda' };
    piezas.push(
      await armar(
        pedido,
        formato,
        pedido.tema,
        {
          ...estilo,
          titular: t(pedido.titular ?? pedido.tema),
          subtitulo: t(pedido.subtitulo),
          cta: t(pedido.cta),
          datos: datosLista,
          plantilla: plantillaUna,
        },
        `${pedido.tipo[0]!.toUpperCase()}${pedido.tipo.slice(1)} · ${pedido.titular ?? pedido.tema}`.slice(0, 120),
      ),
    );
  }

  if (!piezas.length) throw new Error(fallos[0]?.motivo ?? 'No salió ninguna pieza.');
  const limpias = piezas.map(({ ...p }) => {
    delete (p as { _base?: unknown })._base;
    return p as PiezaGenerada;
  });
  const filas = await guardarLote({
    project: pedido.project,
    kit: pedido.kit,
    red: pedido.red,
    brief: pedido.tema,
    resultado: { loteId, formato, piezas: limpias, fallos, compositor: 'sharp', notaCompositor: 'La armó el Estudio de Gossip.' },
    metadata: { estudio: pedido.tipo },
  });
  // Orden estable para carrusel/presentación: como se pidió.
  const orden = new Map(limpias.map((p, i) => [p.url, i]));
  filas.sort((a, b) => (orden.get(a.url ?? '') ?? 0) - (orden.get(b.url ?? '') ?? 0));
  return { loteId, formato, piezas: filas, fallos };
}


/** Las láminas de una presentación, juntas en un PDF listo para mandar. */
export async function presentacionEnPdf(urls: string[], titulo: string): Promise<string> {
  const { PDFDocument } = await import('pdf-lib');
  const sharp = (await import('sharp')).default;
  const pdf = await PDFDocument.create();
  pdf.setTitle(titulo);
  pdf.setProducer('Gossip · Instance Labs');
  for (const u of urls) {
    const r = await fetch(u);
    if (!r.ok) continue;
    const jpg = await sharp(Buffer.from(await r.arrayBuffer())).jpeg({ quality: 88 }).toBuffer();
    const img = await pdf.embedJpg(jpg);
    const pag = pdf.addPage([img.width, img.height]);
    pag.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
  }
  if (!pdf.getPageCount()) throw new Error('No pude armar el PDF.');
  const bytes = Buffer.from(await pdf.save());
  return subirImagen(bytes, 'pdf');
}
