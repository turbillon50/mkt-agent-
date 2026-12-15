import 'server-only';
/**
 * El MOTOR DE PRODUCCIÓN del Estudio: el de InstanceStudio (studio-api), que ya
 * escribe el guion por tomas, produce cada toma, graba la voz y monta por red.
 * Gossip no lo rehace: lo conecta (Luis, 15-dic: "InstanceStudio + Gossip en una
 * sola app"). Cada producción vive en Gossip como una pieza de video con
 * `metadata.produccion` y, al quedar lista, su mp4 se copia al Blob de Gossip.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { creativePieces, type Project, type ProjectBrandKit } from '../db/schema';
import { colorDe } from '../creative/brand-kit';
import { subirImagen } from '../creative/media';
import { guardarMedia } from '../creative/video-audio';

const BASE = () => (process.env.STUDIO_API_URL ?? '').replace(/\/$/, '');

export function motorListo(): boolean {
  return Boolean(process.env.STUDIO_API_URL && process.env.STUDIO_LLAVE);
}

async function llamar<T = any>(ruta: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  if (!motorListo()) throw new Error('El motor de producción no está conectado.');
  const r = await fetch(`${BASE()}${ruta}`, {
    method: init.method ?? (init.body || init.form ? 'POST' : 'GET'),
    headers: {
      'X-Llave': process.env.STUDIO_LLAVE!,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.form ?? (init.body ? JSON.stringify(init.body) : undefined),
    cache: 'no-store',
    signal: AbortSignal.timeout(60_000),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof d?.detail === 'string' ? d.detail : `El motor respondió ${r.status}.`);
  return d as T;
}

/** Redes que el motor sabe montar, con el nombre que ve la persona. */
export const REDES_PRODUCCION = [
  { id: 'ig_reel', nombre: 'Reel de Instagram', forma: '9:16' },
  { id: 'tiktok', nombre: 'TikTok', forma: '9:16' },
  { id: 'yt_shorts', nombre: 'YouTube Shorts', forma: '9:16' },
  { id: 'ig_story', nombre: 'Historias', forma: '9:16' },
  { id: 'ig_post', nombre: 'Post de Instagram', forma: '4:5' },
  { id: 'fb_feed', nombre: 'Facebook', forma: '4:5' },
  { id: 'linkedin', nombre: 'LinkedIn', forma: '1:1' },
  { id: 'yt', nombre: 'YouTube', forma: '16:9' },
  { id: 'x', nombre: 'X', forma: '16:9' },
] as const;

export const VOCES = [
  { id: 'ara', nombre: 'Ara', tipo: 'mujer' },
  { id: 'eve', nombre: 'Eve', tipo: 'mujer' },
  { id: 'aurora', nombre: 'Aurora', tipo: 'mujer' },
  { id: 'celeste', nombre: 'Celeste', tipo: 'mujer' },
  { id: 'carina', nombre: 'Carina', tipo: 'mujer' },
  { id: 'atlas', nombre: 'Atlas', tipo: 'hombre' },
  { id: 'altair', nombre: 'Altair', tipo: 'hombre' },
  { id: 'castor', nombre: 'Castor', tipo: 'hombre' },
  { id: 'cosmo', nombre: 'Cosmo', tipo: 'hombre' },
] as const;

/** La marca del proyecto dentro del motor: nombre, color y logo. */
async function asegurarMarca(project: Project, kit: ProjectBrandKit | null): Promise<string> {
  const id = `g${project.id.replace(/-/g, '').slice(0, 14)}`;
  const primario = colorDe(kit, 'primario') ?? '#2F49E3';
  // Las llaves de paleta del motor: fondo, accion (botón), tinta (texto), halo.
  const paleta = { fondo: '#0B0B0F', accion: primario, tinta: '#FFFFFF', halo: primario };
  const notas = [kit?.tono ? `Tono: ${kit.tono}.` : '', (kit?.palabrasProhibidas ?? []).length ? `No decir: ${kit!.palabrasProhibidas!.join(', ')}.` : '']
    .join(' ')
    .trim()
    .slice(0, 590);
  const marcas = await llamar<{ marcas?: Array<{ id: string; logo_oscuro?: string | null }> }>('/marcas').catch(() => ({ marcas: [] }));
  const ya = (marcas.marcas ?? []).find((m) => m.id === id);
  if (!ya) {
    await llamar('/marcas', { body: { id, nombre: project.name.slice(0, 60), paleta, notas: notas || null } });
  } else {
    await llamar(`/marcas/${id}`, { method: 'PATCH', body: { nombre: project.name.slice(0, 60), paleta, notas: notas || null } }).catch(() => undefined);
  }
  // El logo del proyecto (png) entra una vez; el motor lo pone en el cierre.
  if (kit?.logoUrl && !ya?.logo_oscuro) {
    try {
      const r = await fetch(kit.logoUrl);
      if (r.ok) {
        const tipo = r.headers.get('content-type') ?? '';
        const ext = tipo.includes('svg') ? 'svg' : 'png';
        let buf: Buffer = Buffer.from(await r.arrayBuffer());
        if (!tipo.includes('svg') && !tipo.includes('png')) {
          const sharp = (await import('sharp')).default;
          buf = await sharp(buf).png().toBuffer();
        }
        const form = new FormData();
        form.append('tipo', 'logo_oscuro');
        form.append('archivo', new Blob([new Uint8Array(buf)]), `logo.${ext}`);
        await llamar(`/marcas/${id}/archivo`, { form });
      }
    } catch {
      /* sin logo, el cierre sale con el nombre */
    }
  }
  return id;
}

export interface NuevaProduccion {
  project: Project;
  kit: ProjectBrandKit | null;
  peticion: string;
  redes: string[];
  duracion: number;
  voz?: string | null;
  musicaIa?: boolean;
  revisarGuion?: boolean;
}

export async function crearProduccion(p: NuevaProduccion) {
  const redes = p.redes.filter((r) => REDES_PRODUCCION.some((x) => x.id === r)).slice(0, 6);
  if (!redes.length) throw new Error('Elige al menos una red.');
  const duracion = [10, 15, 20, 30].includes(p.duracion) ? p.duracion : 15;
  const marca = await asegurarMarca(p.project, p.kit);
  const t = await llamar<any>('/trabajos', {
    body: {
      tipo: 'estudio',
      peticion: p.peticion.slice(0, 1200),
      marca,
      formato: redes[0],
      opciones: {
        modo: 'anuncio_ia',
        duracion,
        redes,
        revisar: p.revisarGuion !== false,
        voz_grok: VOCES.some((v) => v.id === p.voz) ? p.voz : 'ara',
        musica_ia: Boolean(p.musicaIa),
      },
    },
  });
  const fila = await guardarMedia({
    project: p.project,
    kit: p.kit,
    red: redRedSocial(redes[0]!),
    tipo: 'video',
    formato: `produccion-${redes[0]}`,
    brief: p.peticion.slice(0, 500),
    prompt: p.peticion,
    modelo: 'instance-studio',
    url: null,
    metadata: { produccion: { trabajoId: t.id, redes, duracion }, estadoVideo: 'pendiente', costoUsd: 0 },
  });
  return { id: fila.id, trabajoId: t.id as string };
}

function redRedSocial(id: string): string {
  if (id.startsWith('ig')) return 'instagram';
  if (id === 'fb_feed') return 'facebook';
  if (id === 'yt' || id === 'yt_shorts') return 'youtube';
  if (id === 'x') return 'twitter';
  return id;
}

async function piezaDe(orgId: string, projectId: string, pieceId: string) {
  const [p] = await db
    .select()
    .from(creativePieces)
    .where(and(eq(creativePieces.id, pieceId), eq(creativePieces.projectId, projectId), eq(creativePieces.orgId, orgId)))
    .limit(1);
  const tid = (p?.metadata as any)?.produccion?.trabajoId as string | undefined;
  if (!p || !tid) throw new Error('Esa producción no es de este proyecto.');
  return { pieza: p, tid };
}

const absoluta = (ruta?: string | null) => (ruta ? `${BASE()}/medios/${ruta.replace(/^\/+/, '')}` : null);

/** Lo que la pantalla necesita, con URLs completas. Si quedó lista, copia el video al Blob. */
export async function verProduccion(orgId: string, projectId: string, pieceId: string) {
  const { pieza, tid } = await piezaDe(orgId, projectId, pieceId);
  const t = await llamar<any>(`/trabajos/${tid}`);
  const videos = (t.piezas ?? []).filter((x: any) => x.clase === 'video');
  let url = pieza.url;
  const copiadas: Record<string, string> = { ...((pieza.metadata as any)?.produccion?.copias ?? {}) };
  if (t.estado === 'listo' && videos.length) {
    let cambio = false;
    for (const v of videos) {
      const origen = v.url ?? absoluta(v.archivo);
      if (!origen || copiadas[origen]) continue;
      const r = await fetch(origen);
      if (!r.ok) continue;
      copiadas[origen] = await subirImagen(Buffer.from(await r.arrayBuffer()), 'mp4');
      cambio = true;
    }
    const principal = videos[0]?.url ?? absoluta(videos[0]?.archivo);
    if (principal && copiadas[principal] && (cambio || url !== copiadas[principal])) {
      url = copiadas[principal];
      await db
        .update(creativePieces)
        .set({
          url,
          metadata: sql`${creativePieces.metadata} || ${JSON.stringify({
            estadoVideo: 'lista',
            produccion: { ...((pieza.metadata as any)?.produccion ?? {}), copias: copiadas, guion: t.guion ?? null },
          })}::jsonb`,
        } as never)
        .where(eq(creativePieces.id, pieza.id));
    }
  }
  const tomasHechas: any[] = t.tomas ?? [];
  return {
    id: pieza.id,
    trabajoId: tid,
    estado: t.estado as string,
    paso: t.paso as string | null,
    error: t.error as string | null,
    estimado: t.estimado as number | null,
    peticion: t.peticion as string,
    opciones: t.opciones ?? {},
    guion: t.guion ?? null,
    tomas: (t.guion?.tomas ?? []).map((g: any) => {
      const h = tomasHechas.find((x) => x.n === g.n);
      return { ...g, clave: absoluta(h?.clave), clip: absoluta(h?.mp4) };
    }),
    videos: videos.map((v: any) => {
      const origen = v.url ?? absoluta(v.archivo);
      return { titulo: v.titulo as string, red: v.datos?.red ?? null, url: (origen && copiadas[origen]) || origen };
    }),
    url,
  };
}

export async function accionProduccion(
  orgId: string,
  projectId: string,
  pieceId: string,
  accion: 'guion' | 'producir' | 'rehacer-toma' | 'remontar',
  datos: { guion?: unknown; n?: number } = {},
) {
  const { tid } = await piezaDe(orgId, projectId, pieceId);
  if (accion === 'guion') await llamar(`/trabajos/${tid}/guion`, { body: { guion: datos.guion } });
  else if (accion === 'producir') await llamar(`/trabajos/${tid}/producir`, { method: 'POST' });
  else if (accion === 'rehacer-toma') await llamar(`/trabajos/${tid}/toma/${Number(datos.n)}/rehacer`, { method: 'POST' });
  else if (accion === 'remontar') await llamar(`/trabajos/${tid}/remontar`, { method: 'POST' });
  if (accion !== 'guion') {
    await db
      .update(creativePieces)
      .set({ metadata: sql`${creativePieces.metadata} || '{"estadoVideo":"pendiente"}'::jsonb` } as never)
      .where(eq(creativePieces.id, pieceId));
  }
  return verProduccion(orgId, projectId, pieceId);
}

export async function listarProducciones(orgId: string, projectId: string) {
  const filas = await db
    .select()
    .from(creativePieces)
    .where(and(eq(creativePieces.projectId, projectId), eq(creativePieces.orgId, orgId), sql`${creativePieces.metadata} ? 'produccion'`))
    .orderBy(sql`${creativePieces.createdAt} desc`)
    .limit(30);
  return filas.map((p) => ({
    id: p.id,
    titulo: p.brief,
    url: p.url,
    estado: ((p.metadata as any)?.estadoVideo as string) ?? 'pendiente',
    redes: ((p.metadata as any)?.produccion?.redes as string[]) ?? [],
    creada: p.createdAt,
  }));
}
