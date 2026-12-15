import 'server-only';
import { and, eq, isNull, or, sql, desc } from 'drizzle-orm';
import { db } from '../db/client';
import { embeddings, knowledge } from '../db/schema';
import { remember } from '../memory/index';

/**
 * Las fuentes de verdad de un proyecto (su Cerebro): páginas, PDFs, Word,
 * Excel, fotos… Luis, 15-dic: "que lo estudie todo y lo ocupe para todo".
 *
 * Cada fuente es UNA fila de `knowledge` (lo que se ve en Cerebro) y varios
 * pedazos en `embeddings` con `projectId`, para que la búsqueda encuentre el
 * párrafo justo y nunca mezcle un proyecto con otro.
 */
const PEDAZO = 1600;

/** El "proyecto" donde vive la copia del conocimiento de la casa (diseño y marketing para redes). */
export const CASA = { id: '00000000-0000-0000-0000-00000000ca5a', orgId: 'casa' } as const;

function partir(texto: string): string[] {
  const limpio = texto.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  const out: string[] = [];
  let i = 0;
  while (i < limpio.length && out.length < 40) {
    let fin = Math.min(limpio.length, i + PEDAZO);
    if (fin < limpio.length) {
      const corte = limpio.lastIndexOf('\n', fin);
      if (corte > i + PEDAZO * 0.5) fin = corte;
    }
    out.push(limpio.slice(i, fin).trim());
    i = fin;
  }
  return out.filter((p) => p.length > 20);
}

export async function guardarFuente(
  proyecto: { id: string; orgId: string },
  f: { titulo: string; contenido: string; source: string | null },
): Promise<string | null> {
  const contenido = f.contenido.trim().slice(0, 60000);
  if (contenido.length < 20) return null;

  // Misma fuente dos veces = se actualiza, no se duplica.
  // La casa no es un proyecto real (no tiene dueño): sus fuentes van sin proyecto,
  // en la organización 'casa', y se encuentran por la etiqueta del vector.
  const campaignId = proyecto.id === CASA.id ? null : proyecto.id;
  const delProyecto = campaignId ? eq(knowledge.campaignId, campaignId) : isNull(knowledge.campaignId);
  let id: string | null = null;
  if (f.source) {
    const [ya] = await db
      .select({ id: knowledge.id })
      .from(knowledge)
      .where(and(eq(knowledge.orgId, proyecto.orgId), delProyecto, eq(knowledge.source, f.source)))
      .limit(1);
    if (ya) {
      id = ya.id;
      await db.update(knowledge).set({ content: contenido, title: f.titulo }).where(eq(knowledge.id, id));
      await db.delete(embeddings).where(and(eq(embeddings.refType, 'knowledge'), eq(embeddings.refId, id)));
    }
  }
  if (!id) {
    const [fila] = await db
      .insert(knowledge)
      .values({ orgId: proyecto.orgId, campaignId, title: f.titulo, content: contenido, source: f.source })
      .returning({ id: knowledge.id });
    id = fila?.id ?? null;
  }
  if (!id) return null;

  const pedazos = partir(contenido);
  for (const [n, p] of pedazos.entries()) {
    await remember({
      refType: 'knowledge',
      refId: id,
      content: `${f.titulo}\n${p}`,
      metadata: { projectId: proyecto.id, titulo: f.titulo, fuente: f.source, pedazo: n },
    }).catch(() => undefined);
  }
  return id;
}

export async function borrarFuente(proyecto: { id: string; orgId: string }, id: string): Promise<boolean> {
  const [fila] = await db
    .select({ id: knowledge.id })
    .from(knowledge)
    .where(and(eq(knowledge.id, id), eq(knowledge.orgId, proyecto.orgId), or(eq(knowledge.campaignId, proyecto.id), isNull(knowledge.campaignId))))
    .limit(1);
  if (!fila) return false;
  await db.delete(embeddings).where(and(eq(embeddings.refType, 'knowledge'), eq(embeddings.refId, id)));
  await db.delete(knowledge).where(eq(knowledge.id, id));
  return true;
}

export async function fuentesDelProyecto(proyecto: { id: string; orgId: string }) {
  return db
    .select()
    .from(knowledge)
    .where(and(eq(knowledge.orgId, proyecto.orgId), eq(knowledge.campaignId, proyecto.id)))
    .orderBy(desc(knowledge.createdAt))
    .limit(200);
}

/** Busca en el Cerebro de ESTE proyecto: por significado y, de respaldo, por palabras. */
export async function consultarCerebro(
  proyecto: { id: string; orgId: string },
  pregunta: string,
  cuantos = 6,
): Promise<Array<{ titulo: string | null; texto: string }>> {
  const vistos = new Set<string>();
  const out: Array<{ titulo: string | null; texto: string }> = [];
  try {
    const { embed } = await import('../memory/embed');
    const vec = await embed(pregunta);
    const literal = `[${vec.join(',')}]`;
    const r: any = await db.execute(sql`
      SELECT content, metadata FROM embeddings
      WHERE ref_type = 'knowledge' AND metadata->>'projectId' = ${proyecto.id}
      ORDER BY embedding <=> ${literal}::vector
      LIMIT ${cuantos}
    `);
    for (const f of r.rows ?? r ?? []) {
      if (vistos.has(f.content)) continue;
      vistos.add(f.content);
      out.push({ titulo: f.metadata?.titulo ?? null, texto: String(f.content) });
    }
  } catch {
    /* sin embeddings: por palabras */
  }
  if (out.length < 2) {
    const palabras = pregunta.toLowerCase().split(/\s+/).filter((w) => w.length > 3).slice(0, 5);
    const filas = await fuentesDelProyecto(proyecto);
    const puntuadas = filas
      .map((k) => ({ k, s: palabras.filter((w) => k.content.toLowerCase().includes(w)).length }))
      .filter((x) => x.s > 0 || palabras.length === 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 3);
    for (const { k } of puntuadas) out.push({ titulo: k.title, texto: k.content.slice(0, 3000) });
  }
  return out.slice(0, cuantos);
}

/** Busca en la copia del conocimiento de la casa (diseño, copy, video, tipografía). */
export async function consultarCasa(pregunta: string, cuantos = 4) {
  return consultarCerebro(CASA, pregunta, cuantos);
}
