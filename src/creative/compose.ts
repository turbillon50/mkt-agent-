/**
 * La composición propia: texto, logo y CTA encima de la imagen base.
 *
 * Es el CAMINO DE RESPALDO. Cuando el proyecto tiene Canva conectado y una
 * plantilla de marca, la pieza la arma Canva (`canva.ts`). Cuando no —que es el
 * caso de todo proyecto que acaba de nacer— la arma esto, con sharp.
 *
 * Que exista este camino es lo que hace que el motor de piezas SIRVA el primer
 * día. Un motor que solo funciona con Canva conectado es un motor apagado para
 * el 100 % de los clientes nuevos.
 *
 * Tres cosas que aquí no son adorno:
 *
 *   · El recorte al tamaño EXACTO de la spec. Gemini devuelve lo que quiere
 *     (pidiéndole 4:5 dio 896×1152). La red cuenta píxeles, así que se recorta
 *     al centro y se redimensiona al número de la spec.
 *   · La zona segura. El titular se coloca DENTRO de ella; si no, la propia
 *     red le pone su botón encima y el cliente no lo ve hasta que ya publicó.
 *   · El velo bajo el texto. Un titular blanco sobre una foto clara no se lee.
 *     Se mide el brillo de la franja donde va a caer y se decide el color del
 *     texto y la opacidad del velo con ese número, no a ojo.
 */
// ESTE IMPORT VA ARRIBA DEL DE SHARP Y NO SE MUEVE.
//
// fontconfig se inicializa una sola vez por proceso, en la primera vez que
// librsvg rasteriza un SVG. Si esa primera vez pasa sin `FONTCONFIG_FILE`
// puesto, la lambda entera se queda pintando cajitas vacías y ya no hay forma de
// arreglarlo en caliente. Ver src/creative/fuentes.ts.
import { pilaDeFuentes, prepararFuentes } from './fuentes';
import sharp from 'sharp';
import { bajarImagen } from './media';
import { zonaSeguraPx, type FormatoSpec } from './specs';
import { colorDe, type ProjectBrandKit } from './brand-kit';

export interface TextosDePieza {
  titular?: string | null;
  cta?: string | null;
  /** Línea chica bajo el titular (capa de texto). */
  subtitulo?: string | null;
  /** Dónde va el bloque de texto. */
  posicion?: 'arriba' | 'centro' | 'abajo';
  /** Tamaño del titular. */
  tamano?: 'chico' | 'normal' | 'grande';
  alineacion?: 'izquierda' | 'centro';
  /** Capa de marca: poner o no el logo. */
  logo?: boolean;
  /** Etiqueta chica arriba a la derecha ("2/5", "NUEVO", "EVENTO"). */
  etiqueta?: string | null;
  /** Plantilla de diseño (Satori): editorial, portada, dividido, tarjeta, dato, cita. */
  plantilla?: string | null;
  /** Datos cortos en chips (precio, m², fecha…). */
  datos?: string[] | null;
}

/** Lo que se midió al componer: con esto se califica contra las reglas. */
export interface MedidasDePieza {
  contraste?: number;
  contrasteMinimo?: number;
  tamTitularPct?: number;
  tamSubPct?: number;
  renglonesTitular?: number;
  coberturaTexto?: number;
  logoAnchoPct?: number;
}

export interface ResultadoComposicion {
  medidas: MedidasDePieza;
  buf: Buffer;
  ancho: number;
  alto: number;
  /** Qué se acabó pintando encima, para poder contarlo en la entrega. */
  puso: { titular: boolean; cta: boolean; logo: boolean };
  /**
   * Con qué fuentes se pintó el texto.
   *
   * No es telemetría de adorno: `listo:false` es EXACTAMENTE el estado en el que
   * salieron las 18 piezas de MOMENTUM con cajitas vacías. Que viaje en el
   * resultado permite que la pantalla y la entrega lo digan con nombre y
   * apellido en vez de que alguien tenga que abrir el JPG para enterarse.
   */
  fuentes: { listo: boolean; familia: string; falta: string[] };
}

/**
 * Contraste WCAG entre dos colores hex (#rgb o #rrggbb).
 *
 * Existe por un bug medido el 22-sep: el color del texto del CTA se elegia
 * segun el brillo de LA FOTO, no del boton. Sobre foto oscura salia texto
 * casi negro encima del boton azul de marca (#0B5FFF): 3.83:1, cuando en
 * blanco daba 5.13:1. El texto va encima del boton, asi que el boton es lo
 * unico contra lo que hay que medirlo.
 */
function luminancia(hex: string): number {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return 0;
  const canal = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  const r = canal(parseInt(h.slice(0, 2), 16) / 255);
  const g = canal(parseInt(h.slice(2, 4), 16) / 255);
  const b = canal(parseInt(h.slice(4, 6), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a: string, b: string): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** El color de texto que mas contrasta contra `fondo`. */
export function textoSobre(fondo: string): string {
  return contraste('#FFFFFF', fondo) >= contraste('#0B0B0F', fondo) ? '#FFFFFF' : '#0B0B0F';
}

/** XML no perdona: un "&" en el copy del cliente rompe el SVG entero. */
function escapar(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Parte el titular en renglones que quepan.
 *
 * Es una estimación por ancho medio de carácter (0.52 del tamaño de letra),
 * no una medición tipográfica real: sharp no expone métricas de fuente. Se
 * queda corto a propósito — que sobre margen es un renglón feo; que falte es
 * texto cortado por el borde.
 */
export function partirEnRenglones(texto: string, anchoUtil: number, tamano: number): string[] {
  const porRenglon = Math.max(8, Math.floor(anchoUtil / (tamano * 0.52)));
  const palabras = texto.split(/\s+/).filter(Boolean);
  const renglones: string[] = [];
  let actual = '';
  for (const p of palabras) {
    if (!actual) {
      actual = p;
    } else if ((actual + ' ' + p).length <= porRenglon) {
      actual += ' ' + p;
    } else {
      renglones.push(actual);
      actual = p;
    }
  }
  if (actual) renglones.push(actual);
  return renglones.slice(0, 4);
}

/** Brillo medio (0–255) de una franja. Con esto se decide blanco o negro. */
async function brilloDe(
  base: sharp.Sharp,
  region: { left: number; top: number; width: number; height: number },
): Promise<number> {
  try {
    const { data } = await base
      .clone()
      .extract(region)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    let suma = 0;
    for (let i = 0; i < data.length; i += 1) suma += data[i]!;
    return suma / data.length;
  } catch {
    // Si la franja se sale del lienzo, se asume oscuro: texto blanco sobre
    // velo es la apuesta que falla más bonito.
    return 90;
  }
}

/**
 * Compone la pieza final.
 *
 * Devuelve PNG siempre; el motor convierte a JPEG cuando la red lo pide (a
 * Instagram por la API solo le entra JPEG).
 */
export async function componer(input: {
  baseBuf: Buffer;
  formato: FormatoSpec;
  kit: ProjectBrandKit | null;
  textos: TextosDePieza;
}): Promise<ResultadoComposicion> {
  const { formato, kit, textos } = input;
  // 15-dic: si trae plantilla, la arma Satori (diseño de verdad); si falla, cae al acomodo clásico.
  if (textos.plantilla) {
    try {
      const { componerConPlantilla } = await import('./plantillas');
      return await componerConPlantilla({ baseBuf: input.baseBuf, formato, kit, textos });
    } catch (e) {
      console.error('[plantilla] cae al acomodo clásico:', e instanceof Error ? e.message : e);
    }
  }
  const W = formato.ancho;
  const H = formato.alto;

  // Cinturón además de tirantes: el import de arriba ya lo dejó listo, pero si
  // alguien reordena los imports esto sigue salvando la pieza.
  const fuentes = prepararFuentes();

  // 1. Al tamaño exacto de la red. `cover` recorta al centro en vez de
  //    deformar: una cara estirada es peor que una cara recortada.
  const base = sharp(input.baseBuf).resize(W, H, { fit: 'cover', position: 'centre' });
  const lienzo = await base.png().toBuffer();

  const z = zonaSeguraPx(formato);
  const margen = Math.max(Math.round(W * 0.06), z.lados + Math.round(W * 0.02));
  const anchoUtil = W - margen * 2;

  const capas: sharp.OverlayOptions[] = [];
  const puso = { titular: false, cta: false, logo: false };
  const medidas: MedidasDePieza = {};

  // Techo del bloque de texto. El logo se dibuja DESPUES del titular y hasta
  // el 22-sep lo hacia a ciegas: en lienzo ancho y bajo (1200x628 de LinkedIn
  // y X, 1280x720 de YouTube) el bloque de texto se topa con el borde de
  // arriba, y el logo aterrizaba encima de la primera letra. Medido en las
  // piezas de MOMENTUM del 20-sep.
  let techoTexto = H;

  // La familia del kit al frente y, detrás, la pila que fontconfig SÍ puede
  // resolver con las fuentes que viajan en el bundle. Antes esto terminaba en
  // `Helvetica, Arial, sans-serif` y en Vercel eso no existe: librsvg no
  // encontraba nada y pintaba una cajita por letra.
  const familia = pilaDeFuentes(
    kit?.tipografias.find((f) => f.rol === 'titulos')?.familia ??
      kit?.tipografias[0]?.familia ??
      null,
  );

  const titular = (textos.titular ?? '').trim();
  const cta = (textos.cta ?? '').trim();

  // 2. El bloque de texto (capa 2): titular, subtítulo y botón. Posición,
  //    tamaño y alineación los escoge quien edita; por omisión, abajo-izquierda.
  const subtitulo = (textos.subtitulo ?? '').trim();
  const posicion = textos.posicion ?? 'abajo';
  const centrado = textos.alineacion === 'centro';
  const factor = textos.tamano === 'grande' ? 1.3 : textos.tamano === 'chico' ? 0.78 : 1;
  if (titular || cta || subtitulo) {
    // 15-dic: el tamaño sale del lado CORTO (en 16:9 el ancho inflaba el
    // titular hasta salirse) y se ajusta solo hasta caber: máx 3 renglones y
    // el bloque en ~55% del alto.
    const ref = Math.min(W, H);
    let tamTitular = Math.round(ref * 0.075 * factor);
    const tamSub = Math.round(ref * 0.036);
    const tamCta = Math.round(ref * 0.038);
    const renglonesSub = subtitulo ? partirEnRenglones(subtitulo, anchoUtil, tamSub).slice(0, 3) : [];
    const altoSub = renglonesSub.length * Math.round(tamSub * 1.4);
    const altoCta = cta ? Math.round(tamCta * 2.6) : 0;
    let renglones: string[] = [];
    let altoTitular = 0;
    let huecos = 0;
    let altoBloque = 0;
    for (let i = 0; i < 12; i++) {
      renglones = titular ? partirEnRenglones(titular, anchoUtil, tamTitular) : [];
      altoTitular = renglones.length * Math.round(tamTitular * 1.18);
      huecos = (altoTitular && (altoSub || altoCta) ? Math.round(tamCta * 0.7) : 0) + (altoSub && altoCta ? Math.round(tamCta * 0.7) : 0);
      altoBloque = altoTitular + altoSub + altoCta + huecos;
      if ((renglones.length <= 3 && altoBloque <= H * 0.55) || tamTitular <= ref * 0.042) break;
      tamTitular = Math.round(tamTitular * 0.9);
    }

    const abajo = Math.max(z.abajo, Math.round(H * 0.08));
    const arriba = Math.max(z.arriba + Math.round(H * 0.04), Math.round(H * 0.07));
    const top =
      posicion === 'arriba'
        ? arriba + (kit?.logoUrl && textos.logo !== false ? Math.round(H * 0.1) : 0)
        : posicion === 'centro'
          ? Math.max(arriba, Math.round((H - altoBloque) / 2))
          : Math.max(z.arriba + 8, H - abajo - altoBloque - Math.round(H * 0.02));

    const franja = {
      left: margen,
      top: Math.max(0, top - Math.round(tamTitular * 0.4)),
      width: Math.min(anchoUtil, W - margen),
      height: Math.max(1, Math.min(altoBloque + Math.round(tamTitular * 0.8), H - Math.max(0, top - Math.round(tamTitular * 0.4)))),
    };
    if (posicion !== 'arriba') techoTexto = franja.top;
    const brillo = await brilloDe(sharp(lienzo), franja);
    const claro = brillo > 140;
    const colorTexto = claro ? '#0B0B0F' : '#FFFFFF';
    const colorSub = claro ? 'rgba(11,11,15,0.78)' : 'rgba(255,255,255,0.86)';
    const colorVelo = claro ? '255,255,255' : '0,0,0';

    const primario = colorDe(kit, 'primario') ?? '#2F49E3';
    const textoCta = textoSobre(primario);
    const x = centrado ? Math.round(W / 2) : margen;
    const ancla = centrado ? ' text-anchor="middle"' : '';

    // `cursor` = borde de arriba del siguiente elemento del bloque.
    let cursor = top;
    const gap = Math.round(tamCta * 0.7);
    let lineas = '';
    for (const r of renglones) {
      lineas += `<text x="${x}" y="${cursor + tamTitular}"${ancla} font-family="${escapar(familia)}" font-size="${tamTitular}" font-weight="800" letter-spacing="-0.5" fill="${colorTexto}">${escapar(r)}</text>`;
      cursor += Math.round(tamTitular * 1.18);
    }
    if (renglonesSub.length) {
      if (renglones.length) cursor += gap;
      for (const r of renglonesSub) {
        lineas += `<text x="${x}" y="${cursor + tamSub}"${ancla} font-family="${escapar(familia)}" font-size="${tamSub}" font-weight="500" fill="${colorSub}">${escapar(r)}</text>`;
        cursor += Math.round(tamSub * 1.4);
      }
    }

    let botones = '';
    if (cta) {
      if (renglones.length || renglonesSub.length) cursor += gap;
      const anchoBoton = Math.min(anchoUtil, Math.round(cta.length * tamCta * 0.62) + tamCta * 2);
      const altoBoton = Math.round(tamCta * 2.4);
      const yBoton = cursor;
      const xBoton = centrado ? Math.round((W - anchoBoton) / 2) : margen;
      botones =
        `<rect x="${xBoton}" y="${yBoton}" rx="${Math.round(altoBoton / 2)}" width="${anchoBoton}" height="${altoBoton}" fill="${primario}"/>` +
        `<rect x="${xBoton + 2}" y="${yBoton + 2}" rx="${Math.round(altoBoton / 2) - 2}" width="${anchoBoton - 4}" height="${Math.round(altoBoton * 0.45)}" fill="rgba(255,255,255,0.18)"/>` +
        `<text x="${xBoton + anchoBoton / 2}" y="${yBoton + altoBoton / 2 + tamCta * 0.36}" text-anchor="middle" font-family="${escapar(familia)}" font-size="${tamCta}" font-weight="700" fill="${textoCta}">${escapar(cta)}</text>`;
      puso.cta = true;
    }

    // El velo sigue al texto: de abajo hacia arriba, de arriba hacia abajo, o
    // parejo y suave cuando el texto va al centro.
    const veloTop = Math.max(0, franja.top - Math.round(H * 0.04));
    const veloAlto = Math.min(H, franja.height + Math.round(H * 0.12));
    // 15-dic (reglas medibles): el velo se refuerza solo hasta que el texto
    // cumpla contraste WCAG (4.5:1; 3:1 si el titular es grande). Se MIDE sobre
    // la foto ya con velo, en la franja donde va el texto.
    const veloSvg = (k: number) => {
      const a = (x: number) => Math.min(0.94, x * k).toFixed(2);
      return posicion === 'centro'
        ? `<rect x="0" y="0" width="${W}" height="${H}" fill="rgba(${colorVelo},${a(0.38)})"/>`
        : posicion === 'arriba'
          ? `<defs><linearGradient id="velo" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(${colorVelo},${a(0.82)})"/><stop offset="60%" stop-color="rgba(${colorVelo},${a(0.5)})"/><stop offset="100%" stop-color="rgba(${colorVelo},0)"/></linearGradient></defs><rect x="0" y="0" width="${W}" height="${veloTop + veloAlto}" fill="url(#velo)"/>`
          : `<defs><linearGradient id="velo" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(${colorVelo},0)"/><stop offset="45%" stop-color="rgba(${colorVelo},${a(0.55)})"/><stop offset="100%" stop-color="rgba(${colorVelo},${a(0.82)})"/></linearGradient></defs><rect x="0" y="${veloTop}" width="${W}" height="${H - veloTop}" fill="url(#velo)"/>`;
    };
    const minimo = tamTitular >= ref * 0.06 && !renglonesSub.length ? 3 : 4.5;
    let velo = veloSvg(1);
    let contrasteMedido = 0;
    for (const k of [1, 1.35, 1.7, 2.1, 2.5]) {
      velo = veloSvg(k);
      const conVelo = await sharp(lienzo)
        .composite([{ input: Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">${velo}</svg>`), top: 0, left: 0 }])
        .png()
        .toBuffer();
      const b = Math.round(await brilloDe(sharp(conVelo), franja));
      const gris = '#' + b.toString(16).padStart(2, '0').repeat(3);
      contrasteMedido = contraste(colorTexto, gris);
      if (contrasteMedido >= minimo) break;
    }
    medidas.contraste = Math.round(contrasteMedido * 10) / 10;
    medidas.contrasteMinimo = minimo;
    medidas.tamTitularPct = Math.round((tamTitular / ref) * 1000) / 10;
    medidas.tamSubPct = Math.round((tamSub / ref) * 1000) / 10;
    medidas.renglonesTitular = renglones.length;
    medidas.coberturaTexto = Math.round(((franja.width * altoBloque) / (W * H)) * 100);
    let etiqueta = '';
    if (textos.etiqueta) {
      const t = textos.etiqueta.slice(0, 18);
      const tam = Math.round(Math.min(W, H) * 0.026);
      const wE = Math.round(t.length * tam * 0.62) + tam * 2;
      const hE = Math.round(tam * 2);
      const xE = W - margen - wE;
      const yE = Math.max(z.arriba + Math.round(H * 0.01), Math.round(H * 0.04));
      etiqueta =
        `<rect x="${xE}" y="${yE}" rx="${Math.round(hE / 2)}" width="${wE}" height="${hE}" fill="rgba(0,0,0,0.55)"/>` +
        `<text x="${xE + wE / 2}" y="${yE + hE / 2 + tam * 0.36}" text-anchor="middle" font-family="${escapar(familia)}" font-size="${tam}" font-weight="700" fill="#FFFFFF">${escapar(t)}</text>`;
    }
    const svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
  ${velo}
  ${lineas}
  ${botones}
  ${etiqueta}
</svg>`;
    capas.push({ input: Buffer.from(svg), top: 0, left: 0 });
    if (renglones.length) puso.titular = true;
  }

  // 3. El logo (capa de marca): arriba a la izquierda, dentro de la zona segura.
  if (kit?.logoUrl && textos.logo !== false) {
    const bytes = await bajarImagen(kit.logoUrl);
    if (bytes) {
      try {
        const topLogo = Math.max(z.arriba + Math.round(H * 0.01), Math.round(H * 0.04));
        // Lo que queda entre el logo y el techo del texto, con un respiro.
        const alto = techoTexto - topLogo - Math.round(H * 0.02);
        // Por debajo de esto el logo sale como una mancha ilegible: antes de
        // encimarlo o de pintar una miniatura sucia, no se pone y se dice.
        const minimo = Math.round(W * 0.05);
        if (alto >= minimo) {
          const logo = await sharp(bytes)
            .resize({
              width: Math.round(W * 0.11),
              height: alto,
              fit: 'inside',
              withoutEnlargement: true,
            })
            .png()
            .toBuffer();
          capas.push({ input: logo, left: margen, top: topLogo });
          puso.logo = true;
          const meta = await sharp(logo).metadata().catch(() => null);
          if (meta?.width) medidas.logoAnchoPct = Math.round((meta.width / W) * 1000) / 10;
        }
      } catch {
        // Un logo que sharp no sabe leer (un SVG raro, un archivo a medias) no
        // tira la pieza entera: sale sin logo y se dice en la nota.
      }
    }
  }

  const buf = capas.length
    ? await sharp(lienzo).composite(capas).png().toBuffer()
    : lienzo;

  return {
    buf,
    ancho: W,
    alto: H,
    puso,
    medidas,
    fuentes: { listo: fuentes.listo, familia, falta: fuentes.falta },
  };
}

/** Instagram por la API solo come JPEG. Esto lo deja en el formato de la red. */
export async function alFormatoDeLaRed(
  buf: Buffer,
  formato: FormatoSpec,
): Promise<{ buf: Buffer; ext: string }> {
  const quiereJpg = formato.archivos.includes('jpg') && !formato.archivos.includes('png');
  if (!quiereJpg) return { buf, ext: 'png' };

  // Se baja la calidad hasta entrar en el tope de peso de la red. Sin esto, un
  // JPEG de 12 MB rebota en Instagram con un error que nadie entiende.
  const topeBytes = (formato.pesoMaxMb ?? 8) * 1024 * 1024;
  for (const q of [92, 85, 78, 70, 60]) {
    const out = await sharp(buf).jpeg({ quality: q, mozjpeg: true }).toBuffer();
    if (out.byteLength <= topeBytes) return { buf: out, ext: 'jpg' };
  }
  return { buf: await sharp(buf).jpeg({ quality: 55, mozjpeg: true }).toBuffer(), ext: 'jpg' };
}
