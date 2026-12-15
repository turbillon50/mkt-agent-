import 'server-only';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import type { ProjectBrandKit } from '../db/schema';
import { colorDe } from './brand-kit';
import type { MedidasDePieza, ResultadoComposicion, TextosDePieza } from './compose';
import { zonaSeguraPx, type FormatoSpec } from './specs';

/**
 * PLANTILLAS DE COMPOSICIÓN (Satori). Luis, 15-dic: "que aprenda a diseñar
 * para cada red". Ya no es solo texto encima de la foto: cada plantilla es un
 * acomodo de diseñador (editorial, dividido, tarjeta, dato, cita, portada),
 * con tipografía real (Montserrat, DM Serif, Inter) y reglas medibles.
 */
export const PLANTILLAS = ['editorial', 'portada', 'dividido', 'tarjeta', 'dato', 'cita'] as const;
export type Plantilla = (typeof PLANTILLAS)[number];

type Nodo = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...hijos: Array<Nodo | string | null | false | undefined>): Nodo => {
  const c = hijos.filter((x) => x !== null && x !== false && x !== undefined) as Array<Nodo | string>;
  return { type, props: { style, children: c.length === 0 ? undefined : c.length === 1 ? c[0] : c } };
};
const img = (src: string, style: Record<string, unknown>): Nodo => ({ type: 'img', props: { src, style } });

let fuentesCache: Array<{ name: string; data: Buffer; weight: number; style: 'normal' | 'italic' }> | null = null;
function fuentes() {
  if (fuentesCache) return fuentesCache;
  const candidatos = [path.join(process.cwd(), 'assets/fonts/satori'), path.join(__dirname, '../../assets/fonts/satori')];
  const dir = candidatos.find((d) => existsSync(d));
  if (!dir) throw new Error('No encontré las fuentes de las plantillas.');
  const f = (archivo: string) => readFileSync(path.join(dir, archivo));
  fuentesCache = [
    { name: 'Montserrat', data: f('montserrat-latin-500-normal.woff'), weight: 500, style: 'normal' },
    { name: 'Montserrat', data: f('montserrat-latin-700-normal.woff'), weight: 700, style: 'normal' },
    { name: 'Montserrat', data: f('montserrat-latin-800-normal.woff'), weight: 800, style: 'normal' },
    { name: 'Montserrat', data: f('montserrat-latin-900-normal.woff'), weight: 900, style: 'normal' },
    { name: 'DM Serif', data: f('dm-serif-display-latin-400-normal.woff'), weight: 400, style: 'normal' },
    { name: 'DM Serif', data: f('dm-serif-display-latin-400-italic.woff'), weight: 400, style: 'italic' },
    { name: 'Inter', data: f('inter-latin-400-normal.woff'), weight: 400, style: 'normal' },
    { name: 'Inter', data: f('inter-latin-600-normal.woff'), weight: 600, style: 'normal' },
  ];
  return fuentesCache;
}

function lum(hex: string) {
  const v = hex.replace('#', '');
  const n = v.length === 3 ? v.split('').map((c) => c + c).join('') : v;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contraste(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
const sobre = (fondo: string) => (contraste('#FFFFFF', fondo) >= contraste('#0B0B0F', fondo) ? '#FFFFFF' : '#0B0B0F');

/** Tamaño del titular según su largo y el lienzo: grande si es corto, nunca diminuto. */
function tamTitular(texto: string, ref: number, factor = 1) {
  const n = texto.length;
  const base = n <= 18 ? 0.11 : n <= 32 ? 0.088 : n <= 50 ? 0.072 : 0.06;
  return Math.max(Math.round(ref * 0.045), Math.round(ref * base * factor));
}

export function plantillaPara(tipo: string | null | undefined, formato: FormatoSpec, indice = 0, total = 1): Plantilla {
  const ancho = formato.ancho > formato.alto * 1.15;
  if (tipo === 'carrusel' || tipo === 'presentacion') {
    if (indice === 0) return 'portada';
    if (indice === total - 1) return 'editorial';
    return ancho || tipo === 'presentacion' ? 'dividido' : indice % 2 ? 'dividido' : 'tarjeta';
  }
  if (tipo === 'anuncio' || tipo === 'ficha') return 'tarjeta';
  if (tipo === 'dato') return 'dato';
  if (tipo === 'cita') return 'cita';
  if (ancho || formato.red === 'linkedin' || formato.red === 'twitter') return 'dividido';
  return 'editorial';
}

export async function componerConPlantilla(input: {
  baseBuf: Buffer;
  formato: FormatoSpec;
  kit: ProjectBrandKit | null;
  textos: TextosDePieza & { plantilla?: string | null; datos?: string[] | null };
}): Promise<ResultadoComposicion> {
  const { formato, kit, textos } = input;
  const W = formato.ancho;
  const H = formato.alto;
  const ref = Math.min(W, H);
  const z = zonaSeguraPx(formato);
  const plantilla = (PLANTILLAS as readonly string[]).includes(textos.plantilla ?? '') ? (textos.plantilla as Plantilla) : plantillaPara(null, formato);
  const primario = colorDe(kit, 'primario') ?? '#2F49E3';
  const oscuro = '#0B0B0F';
  const titular = (textos.titular ?? '').trim();
  const sub = (textos.subtitulo ?? '').trim();
  const cta = (textos.cta ?? '').trim();
  const datos = (textos.datos ?? []).filter(Boolean).slice(0, 4);
  const pad = Math.max(Math.round(W * 0.07), z.lados + Math.round(W * 0.02));
  const padTop = Math.max(Math.round(H * 0.06), z.arriba + Math.round(H * 0.02));
  const padBot = Math.max(Math.round(H * 0.07), z.abajo + Math.round(H * 0.02));

  // La foto, al tamaño exacto, como data URL.
  const foto = await sharp(input.baseBuf).resize(W, H, { fit: 'cover' }).jpeg({ quality: 90 }).toBuffer();
  const fotoUrl = `data:image/jpeg;base64,${foto.toString('base64')}`;
  let logoUrl: string | null = null;
  if (kit?.logoUrl && textos.logo !== false) {
    try {
      const r = await fetch(kit.logoUrl);
      if (r.ok) {
        const png = await sharp(Buffer.from(await r.arrayBuffer())).resize({ width: Math.round(W * 0.11), withoutEnlargement: false }).png().toBuffer();
        logoUrl = `data:image/png;base64,${png.toString('base64')}`;
      }
    } catch {
      logoUrl = null;
    }
  }

  const medidas: MedidasDePieza = {};
  // En vertical (historia/reel 9:16) hay más alto que llenar: el texto crece.
  const alto = H / W > 1.5 ? 1.3 : 1;
  const tT = Math.round(tamTitular(titular, ref, textos.tamano === 'grande' ? 1.15 : textos.tamano === 'chico' ? 0.82 : 1) * alto);
  const tS = Math.round(ref * 0.036 * alto);
  const tC = Math.round(ref * 0.034 * alto);
  medidas.tamTitularPct = Math.round((tT / ref) * 1000) / 10;
  medidas.tamSubPct = Math.round((tS / ref) * 1000) / 10;
  if (logoUrl) medidas.logoAnchoPct = 11;

  const boton = (fondo: string) =>
    cta
      ? h(
          'div',
          {
            display: 'flex', alignSelf: 'flex-start', marginTop: Math.round(tC * 0.9), padding: `${Math.round(tC * 0.6)}px ${Math.round(tC * 1.2)}px`,
            borderRadius: 999, backgroundColor: fondo, color: sobre(fondo), fontFamily: 'Montserrat', fontWeight: 700, fontSize: tC,
            boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
          },
          cta,
        )
      : null;
  const etiqueta = textos.etiqueta
    ? h('div', { position: 'absolute', top: padTop, right: pad, display: 'flex', padding: `${Math.round(ref * 0.008)}px ${Math.round(ref * 0.02)}px`, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.55)', color: '#FFFFFF', fontFamily: 'Inter', fontWeight: 600, fontSize: Math.round(ref * 0.024) }, textos.etiqueta.slice(0, 18))
    : null;
  const logo = logoUrl ? img(logoUrl, { position: 'absolute', top: padTop, left: pad, width: Math.round(W * 0.11) }) : null;
  const titularNodo = (color: string, extra: Record<string, unknown> = {}) =>
    titular ? h('div', { display: 'flex', fontFamily: 'Montserrat', fontWeight: 800, fontSize: tT, lineHeight: 1.08, letterSpacing: -tT * 0.02, color, ...extra }, titular) : null;
  const subNodo = (color: string, extra: Record<string, unknown> = {}) =>
    sub ? h('div', { display: 'flex', marginTop: Math.round(tS * 0.6), fontFamily: 'Inter', fontWeight: 400, fontSize: tS, lineHeight: 1.35, color, ...extra }, sub) : null;
  const chips = (fondo: string, color: string) =>
    datos.length
      ? h('div', { display: 'flex', flexWrap: 'wrap', gap: Math.round(ref * 0.012), marginTop: Math.round(ref * 0.02) },
          ...datos.map((d) => h('div', { display: 'flex', padding: `${Math.round(ref * 0.008)}px ${Math.round(ref * 0.018)}px`, borderRadius: 999, backgroundColor: fondo, color, fontFamily: 'Inter', fontWeight: 600, fontSize: Math.round(ref * 0.026) }, d)))
      : null;

  let arbol: Nodo;
  let fondoTexto = oscuro; // contra qué se lee el texto (para medir contraste)
  let colorTexto = '#FFFFFF';
  let areaTexto = 0.3;

  if (plantilla === 'dividido') {
    const horizontal = W > H * 1.15;
    const panel = oscuro;
    fondoTexto = panel;
    colorTexto = '#FFFFFF';
    areaTexto = horizontal ? 0.45 : 0.42;
    arbol = h('div', { display: 'flex', flexDirection: horizontal ? 'row' : 'column', width: W, height: H, backgroundColor: panel },
      img(fotoUrl, { width: horizontal ? Math.round(W * 0.55) : W, height: horizontal ? H : Math.round(H * 0.58), objectFit: 'cover' }),
      h('div', { display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1, padding: `${padTop}px ${pad}px ${padBot}px ${pad}px` },
        h('div', { display: 'flex', width: Math.round(ref * 0.08), height: Math.round(ref * 0.008), backgroundColor: primario, marginBottom: Math.round(ref * 0.03), borderRadius: 4 }),
        titularNodo('#FFFFFF', { fontSize: Math.round(tT * (horizontal ? 0.8 : 0.85)) }),
        subNodo('rgba(255,255,255,0.82)'),
        chips('rgba(255,255,255,0.12)', '#FFFFFF'),
        boton(primario),
      ),
      logo, etiqueta,
    );
  } else if (plantilla === 'tarjeta') {
    fondoTexto = '#FFFFFF';
    colorTexto = oscuro;
    areaTexto = 0.34;
    arbol = h('div', { display: 'flex', width: W, height: H, position: 'relative' },
      img(fotoUrl, { position: 'absolute', top: 0, left: 0, width: W, height: H, objectFit: 'cover' }),
      h('div', { position: 'absolute', left: pad, right: pad, bottom: padBot, display: 'flex', flexDirection: 'column', padding: Math.round(ref * 0.045), borderRadius: Math.round(ref * 0.035), backgroundColor: 'rgba(255,255,255,0.96)', boxShadow: '0 24px 60px rgba(0,0,0,0.35)' },
        titularNodo(oscuro, { fontSize: Math.round(tT * 0.78) }),
        subNodo('rgba(11,11,15,0.72)'),
        chips('rgba(47,73,227,0.08)', oscuro),
        boton(primario),
      ),
      logo, etiqueta,
    );
  } else if (plantilla === 'dato') {
    fondoTexto = oscuro;
    areaTexto = 0.4;
    const grande = datos[0] ?? titular.split(/\s+/)[0] ?? '';
    const resto = datos[0] ? titular : titular.split(/\s+/).slice(1).join(' ');
    arbol = h('div', { display: 'flex', width: W, height: H, position: 'relative', backgroundColor: oscuro },
      img(fotoUrl, { position: 'absolute', top: 0, left: 0, width: W, height: H, objectFit: 'cover', opacity: 0.28 }),
      h('div', { position: 'absolute', left: pad, right: pad, top: padTop, bottom: padBot, display: 'flex', flexDirection: 'column', justifyContent: 'center' },
        h('div', { display: 'flex', fontFamily: 'Montserrat', fontWeight: 900, fontSize: Math.round(ref * 0.24), lineHeight: 1, color: primario === oscuro ? '#FFFFFF' : '#FFFFFF', letterSpacing: -ref * 0.006 }, grande),
        resto ? h('div', { display: 'flex', marginTop: Math.round(ref * 0.02), fontFamily: 'Montserrat', fontWeight: 700, fontSize: Math.round(tT * 0.7), lineHeight: 1.15, color: '#FFFFFF' }, resto) : null,
        subNodo('rgba(255,255,255,0.8)'),
        boton(primario),
      ),
      logo, etiqueta,
    );
  } else if (plantilla === 'cita') {
    fondoTexto = '#141418';
    areaTexto = 0.45;
    arbol = h('div', { display: 'flex', width: W, height: H, position: 'relative', backgroundColor: oscuro },
      img(fotoUrl, { position: 'absolute', top: 0, left: 0, width: W, height: H, objectFit: 'cover', opacity: 0.35 }),
      h('div', { position: 'absolute', left: pad, right: pad, top: padTop, bottom: padBot, display: 'flex', flexDirection: 'column', justifyContent: 'center' },
        h('div', { display: 'flex', fontFamily: 'DM Serif', fontSize: Math.round(ref * 0.22), lineHeight: 0.8, color: primario }, '“'),
        titular ? h('div', { display: 'flex', fontFamily: 'DM Serif', fontStyle: 'italic', fontSize: Math.round(tT * 1.05), lineHeight: 1.18, color: '#FFFFFF' }, titular) : null,
        sub ? h('div', { display: 'flex', marginTop: Math.round(ref * 0.03), fontFamily: 'Inter', fontWeight: 600, fontSize: tS, color: 'rgba(255,255,255,0.85)' }, `— ${sub}`) : null,
      ),
      logo, etiqueta,
    );
  } else {
    // editorial y portada: foto completa, degradado y bloque de texto.
    const centro = plantilla === 'portada' || textos.posicion === 'centro' || textos.alineacion === 'centro';
    const arriba = textos.posicion === 'arriba';
    fondoTexto = '#121216';
    areaTexto = 0.36;
    const velo = arriba
      ? 'linear-gradient(180deg, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.55) 45%, rgba(0,0,0,0) 75%)'
      : centro
        ? 'linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.72) 50%, rgba(0,0,0,0.35) 100%)'
        : 'linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,0.6) 62%, rgba(0,0,0,0.9) 100%)';
    arbol = h('div', { display: 'flex', width: W, height: H, position: 'relative' },
      img(fotoUrl, { position: 'absolute', top: 0, left: 0, width: W, height: H, objectFit: 'cover' }),
      h('div', { position: 'absolute', top: 0, left: 0, width: W, height: H, display: 'flex', backgroundImage: velo }),
      h('div', { position: 'absolute', left: pad, right: pad, top: padTop + (logoUrl ? Math.round(H * 0.08) : 0), bottom: padBot, display: 'flex', flexDirection: 'column', justifyContent: arriba ? 'flex-start' : centro ? 'center' : 'flex-end', alignItems: centro ? 'center' : 'flex-start', textAlign: centro ? 'center' : 'left' },
        titularNodo('#FFFFFF', { justifyContent: centro ? 'center' : 'flex-start', textAlign: centro ? 'center' : 'left' }),
        subNodo('rgba(255,255,255,0.88)', { justifyContent: centro ? 'center' : 'flex-start', textAlign: centro ? 'center' : 'left' }),
        chips('rgba(255,255,255,0.16)', '#FFFFFF'),
        cta ? h('div', { display: 'flex', alignSelf: centro ? 'center' : 'flex-start' }, boton(primario)!) : null,
      ),
      plantilla === 'portada'
        ? h('div', { position: 'absolute', right: pad, bottom: padBot, display: 'flex', fontFamily: 'Inter', fontWeight: 600, fontSize: Math.round(ref * 0.026), color: 'rgba(255,255,255,0.9)' }, 'Desliza →')
        : null,
      logo, etiqueta,
    );
  }

  const { default: satori } = await import('satori');
  const svg = await satori(arbol as never, { width: W, height: H, fonts: fuentes() as never });
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();

  medidas.contraste = Math.round(contraste(colorTexto, fondoTexto) * 10) / 10;
  medidas.contrasteMinimo = 4.5;
  medidas.renglonesTitular = Math.ceil((titular.length * tT * 0.55) / (W - pad * 2)) || 0;
  medidas.coberturaTexto = Math.round(areaTexto * 100);

  return {
    buf,
    ancho: W,
    alto: H,
    puso: { titular: Boolean(titular), cta: Boolean(cta), logo: Boolean(logoUrl) },
    medidas,
    fuentes: { listo: true, familia: 'Montserrat/DM Serif/Inter', falta: [] },
  };
}
