import 'server-only';
import { and, eq, gte, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { creativePieces, type Project, type ProjectBrandKit } from '../db/schema';
import { fotoDelKit } from './brand-kit';
import { subirImagen } from './media';

/**
 * Video y voz con Grok (xAI). Luis, 15-dic: "podrá hacer video, audio para
 * apps como PITCH8, presentaciones comerciales de marca".
 * Precios xAI (USD por segundo de video): 1.5-lite 720p 0.03 · 1.5 720p 0.14 · 1.5 1080p 0.25.
 * Voz: 15 USD por millón de caracteres.
 */
const XAI = 'https://api.x.ai/v1';
export const PRECIO_SEG: Record<string, Record<string, number>> = {
  'grok-imagine-video-1.5-lite': { '480p': 0.02, '720p': 0.03, '1080p': 0.14 },
  'grok-imagine-video-1.5': { '480p': 0.08, '720p': 0.14, '1080p': 0.25 },
};
const PRECIO_VOZ_CHAR = 15 / 1_000_000;

function llave(): string {
  const k = process.env.XAI_API_KEY;
  if (!k) throw new Error('Falta XAI_API_KEY para video y voz.');
  return k;
}

export function cotizarVideo(segundos: number, calidad: 'normal' | 'alta' = 'normal') {
  const modelo = calidad === 'alta' ? 'grok-imagine-video-1.5' : 'grok-imagine-video-1.5-lite';
  const resolucion = '720p';
  const usd = Math.round(PRECIO_SEG[modelo]![resolucion]! * segundos * 100) / 100;
  return { modelo, resolucion, usd };
}

/** Lo gastado este mes en video/voz para este proyecto (de las piezas guardadas). */
export async function gastoDelMes(project: Project): Promise<number> {
  const inicio = new Date();
  inicio.setUTCDate(1);
  inicio.setUTCHours(0, 0, 0, 0);
  const [r] = await db
    .select({ usd: sql<number>`coalesce(sum((${creativePieces.metadata}->>'costoUsd')::numeric),0)` })
    .from(creativePieces)
    .where(and(eq(creativePieces.projectId, project.id), gte(creativePieces.createdAt, inicio)));
  return Number(r?.usd ?? 0);
}

export function topeMensualUsd(): number {
  return Number(process.env.GOSSIP_TOPE_MEDIA_USD || 15);
}

export async function guardarMedia(input: {
  project: Project;
  kit: ProjectBrandKit | null;
  red: string;
  tipo: 'video' | 'audio';
  formato: string;
  brief: string;
  prompt: string;
  modelo: string;
  url: string | null;
  ancho?: number;
  alto?: number;
  metadata: Record<string, unknown>;
}) {
  const [fila] = await db
    .insert(creativePieces)
    .values({
      orgId: input.project.orgId,
      projectId: input.project.id,
      red: input.red,
      formato: input.formato,
      tipo: input.tipo as never,
      brief: input.brief,
      prompt: input.prompt,
      modelo: input.modelo,
      motor: 'gemini' as never,
      url: input.url,
      ancho: input.ancho ?? null,
      alto: input.alto ?? null,
      kitUsado: fotoDelKit(input.kit),
      estado: 'propuesta',
      metadata: input.metadata,
    })
    .returning();
  return fila!;
}

/** Arranca un video. Con imagen (una pieza) la anima; sin imagen lo crea del texto. */
export async function hacerVideo(input: {
  project: Project;
  kit: ProjectBrandKit | null;
  red: string;
  prompt: string;
  segundos: number;
  vertical: boolean;
  imagenUrl?: string | null;
  calidad?: 'normal' | 'alta';
  conAudio?: boolean;
  esperarSeg?: number;
}) {
  const seg = Math.max(2, Math.min(15, Math.round(input.segundos)));
  const c = cotizarVideo(seg, input.calidad);
  const gastado = await gastoDelMes(input.project);
  if (gastado + c.usd > topeMensualUsd()) {
    throw new Error(
      `Este video costaría ~${c.usd} USD y el proyecto ya lleva ${gastado.toFixed(2)} de ${topeMensualUsd()} USD este mes en video y voz.`,
    );
  }
  const cuerpo: Record<string, unknown> = {
    model: c.modelo,
    prompt: `${input.prompt}\nEstilo: video real, cinematográfico, sin texto en pantalla ni letreros inventados.`,
    duration: seg,
    aspect_ratio: input.vertical ? '9:16' : '16:9',
    resolution: c.resolucion,
  };
  if (input.imagenUrl) cuerpo.image = { url: input.imagenUrl };
  if (input.conAudio === false) cuerpo.generate_audio = false;
  const r = await fetch(`${XAI}/videos/generations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${llave()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok || !d.request_id) throw new Error(d?.error?.message || d?.error || `Grok no aceptó el video (${r.status}).`);
  const fila = await guardarMedia({
    project: input.project,
    kit: input.kit,
    red: input.red,
    tipo: 'video',
    formato: input.vertical ? 'video-916' : 'video-169',
    brief: input.prompt.slice(0, 500),
    prompt: input.prompt,
    modelo: c.modelo,
    url: null,
    ancho: input.vertical ? 720 : 1280,
    alto: input.vertical ? 1280 : 720,
    metadata: { requestId: d.request_id, estadoVideo: 'pendiente', segundos: seg, costoUsd: c.usd, desdeImagen: input.imagenUrl ?? null },
  });
  // Se espera un rato dentro del mismo turno; si tarda más, queda pendiente.
  const limite = Date.now() + (input.esperarSeg ?? 170) * 1000;
  while (Date.now() < limite) {
    await new Promise((res) => setTimeout(res, 8000));
    const v = await revisarVideo(fila.id, d.request_id);
    if (v.estado !== 'pendiente') return { ...v, id: fila.id, usd: c.usd, segundos: seg };
  }
  return { estado: 'pendiente' as const, url: null, id: fila.id, usd: c.usd, segundos: seg };
}

export async function revisarVideo(piezaId: string, requestId: string) {
  const r = await fetch(`${XAI}/videos/${requestId}`, { headers: { Authorization: `Bearer ${llave()}` } });
  const d: any = await r.json().catch(() => ({}));
  if (d.status === 'done' && d.video?.url) {
    const bajada = await fetch(d.video.url);
    const url = await subirImagen(Buffer.from(await bajada.arrayBuffer()), 'mp4');
    const ticks = d.usage?.cost_in_usd_ticks;
    await db
      .update(creativePieces)
      .set({
        url,
        metadata: sql`${creativePieces.metadata} || ${JSON.stringify({ estadoVideo: 'lista', ...(ticks ? { costoUsd: ticks / 1e10 } : {}) })}::jsonb`,
      })
      .where(eq(creativePieces.id, piezaId));
    return { estado: 'lista' as const, url };
  }
  if (d.status === 'done' || d.status === 'failed' || d.status === 'expired') {
    const motivo = d.status === 'done' ? 'Grok no lo entregó (lo frenó su filtro de contenido).' : `Falló: ${d.error?.message ?? d.status}`;
    await db
      .update(creativePieces)
      .set({ estado: 'descartada', metadata: sql`${creativePieces.metadata} || ${JSON.stringify({ estadoVideo: 'fallida', motivo })}::jsonb` })
      .where(eq(creativePieces.id, piezaId));
    return { estado: 'fallida' as const, url: null, motivo };
  }
  return { estado: 'pendiente' as const, url: null };
}

/** Las voces que ofrece Grok. */
export async function vocesDisponibles(): Promise<Array<{ id: string; genero: string | null }>> {
  const r = await fetch(`${XAI}/tts/voices`, { headers: { Authorization: `Bearer ${llave()}` } });
  const d: any = await r.json().catch(() => ({}));
  return (d.voices ?? []).map((v: any) => ({ id: String(v.voice_id), genero: v.gender ?? null }));
}

/** Audio narrado (episodio tipo PITCH8, locución de anuncio, guion de reel). */
export async function hacerVoz(input: {
  project: Project;
  kit: ProjectBrandKit | null;
  texto: string;
  voz?: string;
  idioma?: string;
  titulo?: string;
}) {
  const texto = input.texto.trim();
  if (texto.length < 5 || texto.length > 15000) throw new Error('El guion debe tener entre 5 y 15,000 caracteres.');
  const usd = Math.round(texto.length * PRECIO_VOZ_CHAR * 1000) / 1000;
  const gastado = await gastoDelMes(input.project);
  if (gastado + usd > topeMensualUsd()) throw new Error(`Se pasa del tope de ${topeMensualUsd()} USD de este mes.`);
  const r = await fetch(`${XAI}/tts`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${llave()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: texto, voice_id: input.voz || 'eve', language: input.idioma || 'es-MX' }),
  });
  if (!r.ok) {
    const e = await r.text().catch(() => '');
    throw new Error(`Grok no pudo hacer la voz (${r.status}) ${e.slice(0, 160)}`);
  }
  let buf: Buffer;
  const tipo = r.headers.get('content-type') || '';
  if (tipo.includes('json')) {
    const j: any = await r.json();
    buf = Buffer.from(j.audio || j.data || '', 'base64');
  } else buf = Buffer.from(await r.arrayBuffer());
  if (buf.byteLength < 500) throw new Error('El audio salió vacío.');
  const url = await subirImagen(buf, 'mp3');
  const fila = await guardarMedia({
    project: input.project,
    kit: input.kit,
    red: 'instagram',
    tipo: 'audio',
    formato: 'audio-mp3',
    brief: (input.titulo || texto.slice(0, 80)).slice(0, 500),
    prompt: texto,
    modelo: 'grok-tts',
    url,
    metadata: { voz: input.voz || 'eve', idioma: input.idioma || 'es-MX', costoUsd: usd, caracteres: texto.length, angulo: input.titulo ?? 'Audio' },
  });
  return { id: fila.id, url, usd };
}
