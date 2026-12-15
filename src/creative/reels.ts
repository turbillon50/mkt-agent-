import 'server-only';
/**
 * Reels con TEXTO ANIMADO (9:16). El video lo arma el servicio gossip-reels del
 * servidor de la casa (Remotion): Vercel no puede renderizar video.
 *
 * Costo: la foto base de Grok (si no traen una) y nada más: el render es nuestro.
 * El mp4 se copia al Blob de Gossip; el del servidor se borra solo a las 24 h.
 */
import type { Project, ProjectBrandKit } from '../db/schema';
import { colorDe } from './brand-kit';
import { imagenBaseDe } from './engine';
import { subirImagen } from './media';
import { formatoPorId } from './specs';
import { guardarMedia } from './video-audio';

export interface PedidoReel {
  project: Project;
  kit: ProjectBrandKit | null;
  red: string;
  tema: string;
  titular: string;
  subtitulo?: string | null;
  lista?: string[] | null;
  cta?: string | null;
  etiqueta?: string | null;
  estilo?: 'impacto' | 'editorial' | 'lista';
  segundos?: number;
  /** Foto o video de fondo (una pieza ya hecha, o lo que subió la persona). */
  fondoUrl?: string | null;
  esVideo?: boolean;
  /** Locución ya hecha (hacer-audio). */
  audioUrl?: string | null;
  /** Qué se ve, si hay que generar la foto. */
  escena?: string | null;
}

export function reelsDisponibles(): boolean {
  return Boolean(process.env.REELS_URL && process.env.REELS_TOKEN);
}

export async function hacerReel(p: PedidoReel) {
  if (!reelsDisponibles()) throw new Error('El taller de reels no está conectado.');
  const formato = formatoPorId('instagram-reel');
  if (!formato) throw new Error('No encuentro el formato de reel.');

  let fondo = p.fondoUrl ?? null;
  let promptBase = '';
  if (!fondo) {
    const base = await imagenBaseDe({
      project: p.project,
      kit: p.kit,
      formato,
      brief: `${p.escena ?? p.titular}. Contexto: ${p.tema}`,
      opcion: { angulo: 'reel', direccion: 'Foto real vertical, con aire abajo para el texto; sin letreros ni texto en la imagen.' },
    });
    fondo = await subirImagen(base.buf, 'png');
    promptBase = base.prompt;
  }

  const lista = (p.lista ?? []).filter(Boolean).slice(0, 5);
  const segundos = Math.min(30, Math.max(5, Math.round(p.segundos ?? (lista.length ? 9 : 7))));
  const cuerpo = {
    fondo,
    esVideo: Boolean(p.esVideo),
    titular: p.titular,
    subtitulo: p.subtitulo ?? null,
    lista,
    cta: p.cta ?? null,
    logo: p.kit?.logoUrl ?? null,
    color: colorDe(p.kit, 'primario') ?? '#2F49E3',
    etiqueta: p.etiqueta ?? null,
    estilo: p.estilo ?? (lista.length ? 'lista' : 'impacto'),
    segundos,
    audio: p.audioUrl ?? null,
  };
  const r = await fetch(process.env.REELS_URL!, {
    method: 'POST',
    headers: { 'x-reels-token': process.env.REELS_TOKEN!, 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(250_000),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok || !d?.url) throw new Error(d?.error ? `El reel no salió: ${d.error}` : `El taller de reels respondió ${r.status}.`);

  const bajada = await fetch(d.url);
  if (!bajada.ok) throw new Error('No pude traer el reel del taller.');
  const url = await subirImagen(Buffer.from(await bajada.arrayBuffer()), 'mp4');

  const fila = await guardarMedia({
    project: p.project,
    kit: p.kit,
    red: p.red,
    tipo: 'video',
    formato: 'reel-texto-916',
    brief: `${p.titular} · ${p.tema}`.slice(0, 500),
    prompt: promptBase || p.tema,
    modelo: 'gossip-reels',
    url,
    ancho: 1080,
    alto: 1920,
    metadata: { reel: { ...cuerpo, logo: undefined }, segundos, costoUsd: 0, estadoVideo: 'lista', renderMs: d.ms ?? null },
  });
  return { id: fila.id, url, segundos };
}
