/**
 * El motor de piezas: de un encargo en español a piezas publicables.
 *
 * El camino completo, en orden, y por qué cada paso está donde está:
 *
 *   1. ELEGIR EL LIENZO. La spec de la red manda (`specs.ts`). Antes de pedirle
 *      nada a un modelo ya se sabe que un reel mide 1080×1920 y que a Instagram
 *      solo le entra JPEG. Generar primero y ajustar después es cómo salen las
 *      piezas recortadas.
 *   2. LEER EL KIT del proyecto. Los colores y el tono entran en el prompt.
 *   3. PREGUNTARLE A LA MEMORIA cómo se diseña para esa red.
 *   4. IMAGEN BASE con Gemini — tres ÁNGULOS distintos, no tres versiones de lo
 *      mismo. El issue manda "nunca una sola" y tres variaciones del mismo
 *      encuadre no son opciones, son ruido.
 *   5. COMPONER el texto, el logo y el CTA: Canva si el proyecto lo tiene con
 *      plantilla de marca, si no el compositor propio con sharp.
 *   6. GUARDAR cada pieza con su prompt, su modelo y una foto del kit.
 *
 * Las tres opciones se piden EN PARALELO y una que falle no tumba a las otras.
 * Que el usuario reciba dos piezas es mucho mejor que recibir un error porque
 * la tercera se atoró.
 */
import { randomUUID } from 'node:crypto';
import type { Project, ProjectBrandKit } from '../db/schema';
import { fotoDelKit } from './brand-kit';
import { armarConCanva, canvaConectado, porQueNo } from './canva';
import { alFormatoDeLaRed, componer } from './compose';
import { construirPrompt, generarBase, guiaDeDiseno, MODELO_IMAGEN, type OpcionCreativa } from './gemini';
import { angulosParaRed } from './social-playbooks';
import { almacenListo, bajarImagen, deDataUrl, subirImagen } from './media';
import { elegirFormato, esRed, type FormatoSpec, type RedSlug } from './specs';
import { pedirAHiggsfield, type EncargoHiggsfield } from './higgsfield';

export interface Encargo {
  project: Project;
  kit: ProjectBrandKit | null;
  red: RedSlug;
  /** "historia", "reel", "cuadrado"… Lo que el usuario dijo, tal cual. */
  formatoPista?: string | null;
  /** Qué quiere anunciar, con sus palabras. */
  brief: string;
  titular?: string | null;
  cta?: string | null;
  /** Cuántas opciones. El mínimo es 2: "nunca una sola" es del issue. */
  opciones?: number;
}

export interface PiezaGenerada {
  angulo: string;
  url: string;
  ancho: number;
  alto: number;
  motor: 'canva' | 'sharp';
  modelo: string;
  prompt: string;
  nota: string | null;
  /**
   * Las CAPAS de la pieza (15-dic-2026, Luis: "construir en capas: primero
   * imagen, luego texto"). `base` es la imagen sola ya al tamaño de la red; el
   * texto y el CTA van encima y se pueden cambiar sin volver a generar la
   * imagen.
   */
  capas?: ({ base: string; titular: string | null; cta: string | null } & Record<string, unknown>) | null;
  /** Calificación contra las reglas de diseño medibles. */
  calidad?: import('./reglas-diseno').Calificacion | null;
}

export interface ResultadoMotor {
  loteId: string;
  formato: FormatoSpec;
  piezas: PiezaGenerada[];
  /** Los ángulos que no salieron, con su motivo en español. */
  fallos: Array<{ angulo: string; motivo: string }>;
  /** Cómo se compuso: sirve para decirlo en la pantalla sin adivinar. */
  compositor: 'canva' | 'sharp';
  notaCompositor: string;
}

export class MotorApagado extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = 'MotorApagado';
  }
}

export function motorListo(): { ok: boolean; falta: string[] } {
  const falta: string[] = [];
  if (!process.env.GEMINI_API_KEY && !process.env.XAI_API_KEY) falta.push('XAI_API_KEY');
  if (!almacenListo()) falta.push('RELAY_SECRET');
  return { ok: falta.length === 0, falta };
}

/**
 * Genera el lote.
 *
 * `opciones` se acota entre 2 y 3 a propósito: uno rompe la regla del issue y
 * más de tres es pedirle al cliente que compare seis imágenes casi iguales, que
 * es como no darle ninguna.
 */
export async function generarPiezas(encargo: Encargo): Promise<ResultadoMotor> {
  const listo = motorListo();
  if (!listo.ok) {
    throw new MotorApagado(
      `Falta configurar ${listo.falta.join(' y ')} para poder hacer piezas en este entorno.`,
    );
  }

  const formato = elegirFormato(encargo.red, encargo.formatoPista ?? null);
  const cuantas = Math.min(3, Math.max(2, encargo.opciones ?? 3));
  const loteId = randomUUID();

  /*
   * EL APRENDIZAJE entra aquí, junto: la memoria de diseño de la casa, lo que
   * está funcionando esta semana en ESA red y lo que este cliente ya corrigió.
   * Así cada pieza sale con lo último que se sabe, no solo con la spec.
   */
  const [memoria, tendencia, lecciones] = await Promise.all([
    guiaDeDiseno(formato).catch(() => ''),
    import('./tendencias').then((m) => m.tendenciaDeLaRed(encargo.red)).catch(() => ''),
    import('../autonomia/lecciones')
      .then(async (m) => m.leccionesComoTexto(await m.leccionesParecidas(encargo.project.id, encargo.brief, 4)))
      .catch(() => ''),
  ]);
  const guia = [memoria, tendencia, lecciones].filter(Boolean).join(' · ').slice(0, 2400);

  // ¿Canva puede? Se pregunta UNA vez para el lote, no una por pieza: son tres
  // llamadas idénticas a Composio para obtener la misma respuesta.
  const conCanva = await canvaConectado(encargo.project).catch(() => false);
  const notaCompositor = await porQueNo(encargo.project).catch(
    () => 'La pieza la armó Gossip.',
  );

  const angulos = angulosParaRed(encargo.red).slice(0, cuantas);
  const intentos = await Promise.allSettled(
    angulos.map((opcion) =>
      unaPieza({ encargo, formato, opcion, guia, conCanva }),
    ),
  );

  const piezas: PiezaGenerada[] = [];
  const fallos: Array<{ angulo: string; motivo: string }> = [];

  intentos.forEach((r, i) => {
    const angulo = angulos[i]!.angulo;
    if (r.status === 'fulfilled') piezas.push(r.value);
    else {
      fallos.push({
        angulo,
        motivo: r.reason instanceof Error ? r.reason.message : 'No se pudo generar.',
      });
    }
  });

  if (piezas.length === 0) {
    throw new MotorApagado(
      fallos[0]?.motivo ?? 'No se pudo generar ninguna pieza. Inténtalo otra vez.',
    );
  }

  return {
    loteId,
    formato,
    piezas,
    fallos,
    compositor: piezas.some((p) => p.motor === 'canva') ? 'canva' : 'sharp',
    notaCompositor,
  };
}

async function unaPieza(input: {
  encargo: Encargo;
  formato: FormatoSpec;
  opcion: OpcionCreativa;
  guia: string;
  conCanva: boolean;
}): Promise<PiezaGenerada> {
  const { encargo, formato, opcion, guia, conCanva } = input;

  const p = await construirPrompt({
    project: encargo.project,
    kit: encargo.kit,
    formato,
    brief: encargo.brief,
    opcion,
    guiaDeDiseno: guia,
  });
  const base = await generarBase(p);
  const bytes = deDataUrl(base.dataUrl);
  if (!bytes) throw new Error('El modelo no devolvió una imagen usable.');

  // Camino Canva. Si no puede, no se insiste: se compone aquí y el usuario
  // recibe su pieza igual, con la nota de por qué.
  if (conCanva) {
    const canva = await armarConCanva(encargo.project, {
      formato,
      titular: encargo.titular ?? null,
      cta: encargo.cta ?? null,
    }).catch(() => null);
    if (canva) {
      return {
        angulo: opcion.angulo,
        url: canva.url,
        ancho: formato.ancho,
        alto: formato.alto,
        motor: 'canva',
        modelo: MODELO_IMAGEN,
        prompt: p.prompt,
        nota: null,
      };
    }
  }

  const { calificar, titularQueCumple } = await import('./reglas-diseno');
  let textosPieza = { titular: encargo.titular ?? null, cta: encargo.cta ?? null };
  let compuesta = await componer({ baseBuf: bytes.buf, formato, kit: encargo.kit, textos: textosPieza });
  let calidad = calificar(compuesta.medidas, textosPieza);
  if (!calidad.cumple && titularQueCumple(textosPieza.titular) !== textosPieza.titular) {
    textosPieza = { ...textosPieza, titular: titularQueCumple(textosPieza.titular) };
    compuesta = await componer({ baseBuf: bytes.buf, formato, kit: encargo.kit, textos: textosPieza });
    calidad = calificar(compuesta.medidas, textosPieza);
  }
  const final = await alFormatoDeLaRed(compuesta.buf, formato);
  const url = await subirImagen(final.buf, final.ext);
  // Capa 1 (la imagen sola) se guarda aparte para poder rehacer el texto.
  const baseSola = await alFormatoDeLaRed(
    await sharpCover(bytes.buf, formato.ancho, formato.alto),
    formato,
  ).catch(() => null);
  const baseUrl = baseSola ? await subirImagen(baseSola.buf, baseSola.ext).catch(() => null) : null;

  const faltas: string[] = [];
  if (encargo.kit?.logoUrl && !compuesta.puso.logo) faltas.push('el logo no se pudo leer');
  if (!encargo.kit?.logoUrl) faltas.push('este proyecto todavía no tiene logo cargado');

  return {
    angulo: opcion.angulo,
    url,
    ancho: compuesta.ancho,
    alto: compuesta.alto,
    motor: 'sharp',
    modelo: MODELO_IMAGEN,
    prompt: p.prompt,
    nota: faltas.length ? faltas.join(' y ') : null,
    capas: baseUrl ? { base: baseUrl, titular: textosPieza.titular, cta: encargo.cta ?? null } : null,
    calidad,
  };
}

// ---------------------------------------------------------------------------
// Higgsfield: producto, UGC y video
// ---------------------------------------------------------------------------

export interface EncargoHiggs {
  project: Project;
  kit: ProjectBrandKit | null;
  encargo: EncargoHiggsfield;
  red: RedSlug;
  formatoPista?: string | null;
  brief: string;
}

/**
 * La pieza de Higgsfield. Se trae a nuestro almacén en vez de dejar la URL del
 * proveedor: la suya caduca y una galería llena de imágenes rotas en tres meses
 * no es una galería.
 */
export async function generarConHiggsfield(
  e: EncargoHiggs,
): Promise<{ pieza: PiezaGenerada; formato: FormatoSpec } | { error: string }> {
  const formato = elegirFormato(e.red, e.formatoPista ?? null);
  const { kitComoPrompt } = await import('./brand-kit');

  const prompt = [
    e.brief,
    kitComoPrompt(e.kit, e.project),
    `Lienzo: ${formato.ancho} × ${formato.alto} px (${formato.ratio}).`,
  ].join(' ');

  const r = await pedirAHiggsfield({
    encargo: e.encargo,
    prompt,
    aspectRatio: formato.ratio.includes('.') ? '16:9' : formato.ratio,
    soulId: e.kit?.soulId ?? null,
  });
  if ('error' in r) return r;

  const bytes = await bajarImagen(r.pieza.url);
  const url = bytes && almacenListo() ? await subirImagen(bytes, 'png') : r.pieza.url;

  return {
    formato,
    pieza: {
      angulo: e.encargo,
      url,
      ancho: formato.ancho,
      alto: formato.alto,
      motor: 'sharp',
      modelo: r.pieza.modelo,
      prompt: r.pieza.prompt,
      nota: bytes ? null : 'La imagen se quedó alojada en Higgsfield.',
    },
  };
}

/** Para las rutas: valida la red que llegó de fuera sin confiar en ella. */
export function redOThrow(v: unknown): RedSlug {
  if (!esRed(v)) throw new Error('Esa red no está en el catálogo de Gossip.');
  return v;
}

export { fotoDelKit };

/** Recorta al centro al tamaño exacto (la capa 1 sin texto). */
async function sharpCover(buf: Buffer, w: number, h: number): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  return sharp(buf).resize(w, h, { fit: 'cover', position: 'centre' }).png().toBuffer();
}

/**
 * Rehace SOLO la capa de texto de una pieza: misma imagen base, nuevo titular
 * y CTA. No vuelve a pedir la imagen (ni cobra otra).
 */
export async function recomponerTexto(input: {
  baseUrl: string;
  formato: FormatoSpec;
  kit: ProjectBrandKit | null;
  titular: string | null;
  cta: string | null;
  estilo?: Omit<import('./compose').TextosDePieza, 'titular' | 'cta'>;
}): Promise<string> {
  const base = await bajarImagen(input.baseUrl);
  if (!base) throw new Error('No encontré la imagen base de esta pieza.');
  const compuesta = await componer({
    baseBuf: base,
    formato: input.formato,
    kit: input.kit,
    textos: { titular: input.titular, cta: input.cta, ...(input.estilo ?? {}) },
  });
  const final = await alFormatoDeLaRed(compuesta.buf, input.formato);
  return subirImagen(final.buf, final.ext);
}


/**
 * Capa 1 suelta: una imagen limpia al tamaño del formato, para el Estudio
 * (carrusel, historia, anuncio, cartel, ficha, presentación).
 */
export async function imagenBaseDe(input: {
  project: Project;
  kit: ProjectBrandKit | null;
  formato: FormatoSpec;
  brief: string;
  opcion: OpcionCreativa;
  guia?: string;
}): Promise<{ buf: Buffer; prompt: string }> {
  const p = await construirPrompt({
    project: input.project,
    kit: input.kit,
    formato: input.formato,
    brief: input.brief,
    opcion: input.opcion,
    guiaDeDiseno: input.guia ?? '',
  });
  const base = await generarBase(p);
  const bytes = deDataUrl(base.dataUrl);
  if (!bytes) throw new Error('El modelo no devolvió una imagen usable.');
  return { buf: await sharpCover(bytes.buf, input.formato.ancho, input.formato.alto), prompt: p.prompt };
}
