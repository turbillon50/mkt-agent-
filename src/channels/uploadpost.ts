/**
 * Upload-Post: conectar redes y publicar sin apps propias aprobadas.
 *
 * Cada proyecto de Gossip es un perfil en Upload-Post (`goossip-<id>`). El
 * dueño conecta sus redes desde una liga firmada de 48 h con el nombre de su
 * marca, y desde ahí Gossip publica en Instagram, Facebook, TikTok, X,
 * YouTube, LinkedIn y Threads con el estilo de cada una.
 *
 * Nunca se crea un perfil más allá del límite del plan: así no se dispara el
 * auto-upgrade (cobro) de Upload-Post.
 */
import type { Project } from '../db/schema';
import type { PublishInput, PublishResult } from './base';

const API = 'https://api.upload-post.com/api';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL_PUBLICA || 'https://vliving.life';

/** Toolkit de Gossip → plataforma de Upload-Post. */
export const PLATAFORMA: Record<string, string> = {
  facebook: 'facebook',
  instagram: 'instagram',
  tiktok: 'tiktok',
  twitter: 'x',
  x: 'x',
  youtube: 'youtube',
  linkedin: 'linkedin',
  threads: 'threads',
};

export const REDES_UPLOAD = ['instagram', 'facebook', 'tiktok', 'x', 'youtube', 'linkedin', 'threads'];

function llave(): string {
  const k = process.env.UPLOAD_POST_API_KEY ?? '';
  if (!k) throw new Error('Falta la llave de publicación (UPLOAD_POST_API_KEY).');
  return k;
}

export function uploadPostListo(): boolean {
  return Boolean(process.env.UPLOAD_POST_API_KEY);
}

async function pedir(metodo: string, ruta: string, cuerpo?: unknown): Promise<{ status: number; data: any }> {
  const r = await fetch(API + ruta, {
    method: metodo,
    headers: { Authorization: `Apikey ${llave()}`, 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    cache: 'no-store',
  });
  let data: any = {};
  try {
    data = await r.json();
  } catch {
    data = {};
  }
  return { status: r.status, data };
}

export function perfilDe(projectId: string): string {
  return `goossip-${projectId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}`.toLowerCase();
}

/** Qué redes tiene conectadas el proyecto: { instagram: 'cuenta', ... }. */
export async function redesConectadas(projectId: string): Promise<Record<string, string>> {
  if (!uploadPostListo()) return {};
  const { status, data } = await pedir('GET', `/uploadposts/users/${perfilDe(projectId)}`);
  if (status === 404) return {};
  if (status !== 200) throw new Error(data?.message || `Upload-Post respondió ${status}`);
  const sa = data?.profile?.social_accounts ?? {};
  const out: Record<string, string> = {};
  for (const [red, v] of Object.entries<any>(sa)) {
    if (!v) continue;
    out[red] = typeof v === 'object' ? String(v.display_name || v.username || 'conectada') : String(v);
  }
  return out;
}

async function asegurarPerfil(project: Project): Promise<string> {
  const u = perfilDe(project.id);
  const ya = await pedir('GET', `/uploadposts/users/${u}`);
  if (ya.status === 200) return u;
  const lista = await pedir('GET', '/uploadposts/users');
  if (lista.status !== 200) throw new Error(lista.data?.message || 'No pude leer los perfiles de publicación.');
  const usados = (lista.data?.profiles ?? []).length;
  const tope = Number(lista.data?.limit ?? 0);
  if (usados >= tope) {
    throw new Error(
      `El plan de publicación permite ${tope} marcas con redes conectadas y ya están ocupadas. Hay que subir de plan para conectar otra.`,
    );
  }
  const nuevo = await pedir('POST', '/uploadposts/users', { username: u, display_name: project.name.slice(0, 100) });
  if (nuevo.status !== 200 && nuevo.status !== 201) {
    throw new Error(nuevo.data?.message || `No pude crear el perfil de publicación (${nuevo.status}).`);
  }
  return u;
}

/** La liga firmada (48 h) para que el dueño conecte sus redes con su propio login. */
export async function ligaParaConectar(project: Project, logo?: string | null, red?: string | null): Promise<string> {
  const u = await asegurarPerfil(project);
  // Luis, 15-dic: se conecta red por red, desde su propio botón.
  const una = red && REDES_UPLOAD.includes(red) ? red : null;
  const cuerpo: Record<string, unknown> = {
    username: u,
    redirect_url: `${APP_URL}/projects/${project.id}/conexiones?redes=listo`,
    redirect_button_text: 'Volver a Gossip',
    connect_title: `Conecta las redes de ${project.name}`,
    connect_description: 'Entra con tu cuenta en cada red. Así publicamos por ti, con el estilo de cada una.',
    platforms: una ? [una] : REDES_UPLOAD,
    language: 'es',
    connect_theme: 'light',
    show_calendar: false,
  };
  if (logo && /^https?:\/\//.test(logo)) cuerpo.logo_image = logo;
  const { status, data } = await pedir('POST', '/uploadposts/users/generate-jwt', cuerpo);
  if (status !== 200 || !data?.access_url) throw new Error(data?.message || `No pude generar la liga (${status}).`);
  return data.access_url as string;
}

/** Quita UNA red del proyecto; las demás quedan como están. */
export async function desconectarRed(project: Project, red: string): Promise<void> {
  if (!REDES_UPLOAD.includes(red)) throw new Error('Esa red no existe.');
  const u = perfilDe(project.id);
  const { status, data } = await pedir('DELETE', '/uploadposts/users/social', {
    profile_username: u,
    social_platform: red,
  });
  if (status >= 300) throw new Error(data?.message || `No pude quitar la red (${status}).`);
}

/** ¿Esta red de este proyecto sale por Upload-Post? */
export async function publicaPorUploadPost(projectId: string, toolkit: string): Promise<boolean> {
  const p = PLATAFORMA[toolkit];
  if (!p || !uploadPostListo()) return false;
  try {
    const r = await redesConectadas(projectId);
    return Boolean(r[p]);
  } catch {
    return false;
  }
}

const ES_VIDEO = /\.(mp4|mov|webm|m4v)(\?|$)/i;

export async function publicarPorUploadPost(
  project: Project,
  toolkit: string,
  input: PublishInput,
  opciones: { cuando?: Date | null } = {},
): Promise<PublishResult> {
  const plataforma = PLATAFORMA[toolkit];
  if (!plataforma) throw new Error(`Por ${toolkit} no se publica con Upload-Post.`);
  const texto = (input.texto || '').trim();
  const medias = [...(input.medias ?? []), ...(input.media ? [input.media] : [])].filter(
    (m, i, a) => m && a.indexOf(m) === i,
  ) as string[];
  const hayVideo = medias.some((m) => ES_VIDEO.test(m));
  const form = new FormData();
  form.append('user', perfilDe(project.id));
  form.append('platform[]', plataforma);
  const titulo = (input.titulo || texto.split('\n')[0] || project.name).slice(0, plataforma === 'tiktok' ? 90 : 100);
  form.append('title', plataforma === 'youtube' || plataforma === 'tiktok' ? titulo : texto.slice(0, 2200));
  form.append('description', texto.slice(0, 5000));
  if (plataforma === 'tiktok') form.append('tiktok_description', texto.slice(0, 4000));
  if (plataforma === 'instagram') form.append('instagram_description', texto.slice(0, 2200));
  if (plataforma === 'threads') form.append('threads_title', texto.slice(0, 500));
  if (input.link && plataforma === 'linkedin') form.append('link_url', input.link);
  if (input.primerComentario) form.append('first_comment', input.primerComentario.slice(0, 2000));
  if (input.tipo === 'historia') {
    if (plataforma === 'instagram') form.append('media_type', 'STORIES');
    else if (plataforma === 'facebook') form.append('facebook_media_type', 'STORIES');
    else throw new Error('Las historias solo salen en Instagram y Facebook.');
  } else if (input.tipo === 'reel' && plataforma === 'facebook') {
    form.append('facebook_media_type', 'REELS');
  }
  if (opciones.cuando && opciones.cuando.getTime() > Date.now() + 120_000) {
    form.append('scheduled_date', opciones.cuando.toISOString());
  }
  let ruta = '/upload_text';
  if (medias.length) {
    if (hayVideo && medias.length === 1) {
      ruta = '/upload';
      form.append('video', medias[0]);
    } else if (hayVideo && !['instagram', 'threads'].includes(plataforma)) {
      throw new Error('Mezclar fotos y video en un carrusel solo se puede en Instagram y Threads.');
    } else {
      ruta = '/upload_photos';
      for (const m of medias.slice(0, plataforma === 'tiktok' ? 35 : 20)) form.append('photos[]', m);
    }
  } else if (['instagram', 'tiktok', 'youtube'].includes(plataforma)) {
    throw new Error(`${plataforma[0].toUpperCase() + plataforma.slice(1)} necesita imagen o video.`);
  }
  const r = await fetch(API + ruta, {
    method: 'POST',
    headers: { Authorization: `Apikey ${llave()}`, 'Idempotency-Key': crypto.randomUUID() },
    body: form,
  });
  let data: any = {};
  try {
    data = await r.json();
  } catch {
    data = {};
  }
  if (r.status >= 400 || data?.success === false) {
    throw new Error(data?.message || data?.error || `Upload-Post respondió ${r.status}`);
  }
  const res = data?.results?.[plataforma] ?? data?.result ?? {};
  return {
    toolkit,
    id: String(res?.post_id ?? res?.id ?? data?.request_id ?? data?.job_id ?? '') || null,
    url: res?.url ?? res?.post_url ?? null,
    mediaPublicada: medias.length > 0,
    advertencia: r.status === 202 || data?.scheduled ? 'Quedó programada.' : data?.request_id ? 'Se está subiendo; la liga aparece en unos minutos.' : null,
  };
}
