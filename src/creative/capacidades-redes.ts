/**
 * Hasta dónde podemos actuar en cada red POR LA API (Upload-Post).
 * Fuente: docs.upload-post.com (upload_photos, upload, upload_text), leídas el
 * 15-dic-2026. Esto es lo que Gossip SÍ puede publicar solo; lo que no está
 * aquí se hace a mano en la app de la red.
 */
export interface CapacidadRed {
  red: string;
  nombre: string;
  texto: boolean;
  foto: boolean;
  carrusel: string | null;
  historia: boolean;
  video: string | null;
  primerComentario: boolean;
  programar: boolean;
  limites: string[];
  noSePuede: string[];
}

export const CAPACIDADES: Record<string, CapacidadRed> = {
  instagram: {
    red: 'instagram', nombre: 'Instagram',
    texto: false, foto: true, carrusel: 'sí (fotos y videos mezclados)', historia: true,
    video: 'Reel (por defecto) o Historia; portada propia; compartir al feed',
    primerComentario: true, programar: true,
    limites: ['Siempre necesita imagen o video.', 'Texto alternativo hasta 1,000 caracteres por imagen.'],
    noSePuede: ['Solo texto, sin imagen.', 'Música con licencia del catálogo de Instagram (solo nombre de audio).'],
  },
  facebook: {
    red: 'facebook', nombre: 'Facebook',
    texto: true, foto: true, carrusel: 'sí (álbum; el texto va con la primera)', historia: true,
    video: 'Reel 3–90 s 9:16, video de página hasta 4 h, Historia hasta 60 s',
    primerComentario: true, programar: true,
    limites: ['Si hay varias páginas conectadas, hay que decir a cuál.'],
    noSePuede: ['Grupos personales.'],
  },
  tiktok: {
    red: 'tiktok', nombre: 'TikTok',
    texto: false, foto: true, carrusel: 'sí, hasta 35 fotos (modo foto)', historia: false,
    video: '3 s a 10 min, MP4/MOV/WebM, hasta 3 GB',
    primerComentario: true, programar: true,
    limites: ['Título 90 caracteres; descripción 4,000.', 'Máximo 15 publicaciones al día y 6 por minuto por cuenta.', 'Puede tardar ~3 min en aparecer la liga.'],
    noSePuede: ['Solo texto.', 'Historias.'],
  },
  youtube: {
    red: 'youtube', nombre: 'YouTube',
    texto: false, foto: false, carrusel: null, historia: false,
    video: 'Video o Short; título obligatorio; público/no listado/privado; miniatura propia',
    primerComentario: true, programar: true,
    limites: ['Siempre lleva título.'],
    noSePuede: ['Fotos o publicaciones de comunidad.'],
  },
  x: {
    red: 'x', nombre: 'X',
    texto: true, foto: true, carrusel: 'hasta 4 fotos por post (más = hilo)', historia: false,
    video: 'sí, va en el primer post del hilo',
    primerComentario: true, programar: true,
    limites: ['280 caracteres por post; lo largo se vuelve hilo.', 'X quita las ligas del texto.'],
    noSePuede: ['Historias.'],
  },
  linkedin: {
    red: 'linkedin', nombre: 'LinkedIn',
    texto: true, foto: true, carrusel: 'varias imágenes', historia: false,
    video: 'sí, con miniatura y subtítulos',
    primerComentario: true, programar: true,
    limites: ['Perfil personal o página de empresa conectada.'],
    noSePuede: ['Historias.'],
  },
  threads: {
    red: 'threads', nombre: 'Threads',
    texto: true, foto: true, carrusel: 'hasta 20 por post (más = varios posts)', historia: false,
    video: 'sí',
    primerComentario: true, programar: true,
    limites: ['Etiqueta de tema de 1 a 50 caracteres.'],
    noSePuede: ['Historias.'],
  },
};

export function capacidadComoTexto(): string {
  return Object.values(CAPACIDADES)
    .map(
      (c) =>
        `- ${c.nombre}: ${[c.texto ? 'texto' : null, c.foto ? 'foto' : null, c.carrusel ? `carrusel (${c.carrusel})` : null, c.historia ? 'historia' : null, c.video ? `video (${c.video})` : null].filter(Boolean).join(', ')}. No: ${c.noSePuede.join(' ')}`,
    )
    .join('\n');
}
