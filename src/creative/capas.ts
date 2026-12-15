/**
 * Capas de una pieza: 1) imagen base, 2) texto (titular + CTA), 3) marca
 * (logo y colores del kit, que se aplican al componer). Aquí se rehace la capa
 * 2 sin tocar la 1.
 */
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { creativePieces } from '../db/schema';
import { getBrandKit } from './brand-kit';
import { recomponerTexto } from './engine';
import { formatoPorId } from './specs';

type Estilo = {
  subtitulo?: string | null;
  posicion?: 'arriba' | 'centro' | 'abajo';
  tamano?: 'chico' | 'normal' | 'grande';
  alineacion?: 'izquierda' | 'centro';
  logo?: boolean;
  etiqueta?: string | null;
  plantilla?: string | null;
  datos?: string[] | null;
};
type Capas = { base: string; titular: string | null; cta: string | null } & Estilo;

export async function cambiarTextoDePieza(input: {
  orgId: string;
  projectId: string;
  pieceId: string;
  titular: string | null;
  cta: string | null;
  estilo?: Estilo;
}): Promise<{ url: string; capas: Capas; antes: Capas; formato: string }> {
  const [pieza] = await db
    .select()
    .from(creativePieces)
    .where(
      and(
        eq(creativePieces.id, input.pieceId),
        eq(creativePieces.projectId, input.projectId),
        eq(creativePieces.orgId, input.orgId),
      ),
    )
    .limit(1);
  if (!pieza) throw new Error('Esa pieza no es de este proyecto.');
  const meta = (pieza.metadata ?? {}) as { capas?: Capas | null };
  if (!meta.capas?.base) {
    throw new Error('Esta pieza se hizo antes de las capas: pídele una nueva y ya se podrá editar el texto.');
  }
  const formato =
    formatoPorId(pieza.formato) ??
    (pieza.formato === 'presentacion-169' ? (await import('./estudio')).PRESENTACION : null);
  if (!formato) throw new Error('No reconozco el formato de esta pieza.');
  const kit = await getBrandKit(input.orgId, input.projectId).catch(() => null);
  const titular = input.titular?.trim() || null;
  const cta = input.cta?.trim() || null;
  // Lo que no se manda se queda como estaba (editar el texto no borra la posición).
  const previo: Estilo = {
    subtitulo: meta.capas.subtitulo ?? null,
    posicion: meta.capas.posicion,
    tamano: meta.capas.tamano,
    alineacion: meta.capas.alineacion,
    logo: meta.capas.logo,
    etiqueta: meta.capas.etiqueta ?? null,
    plantilla: meta.capas.plantilla ?? null,
    datos: meta.capas.datos ?? null,
  };
  const estilo: Estilo = { ...previo, ...Object.fromEntries(Object.entries(input.estilo ?? {}).filter(([, v]) => v !== undefined)) };
  const url = await recomponerTexto({ baseUrl: meta.capas.base, formato, kit, titular, cta, estilo });
  const capas: Capas = { base: meta.capas.base, titular, cta, ...estilo };
  await db
    .update(creativePieces)
    .set({ url, metadata: { ...(pieza.metadata ?? {}), capas }, updatedAt: new Date() } as never)
    .where(eq(creativePieces.id, pieza.id));
  return { url, capas, antes: meta.capas, formato: pieza.formato };
}

/** Borra la pieza (y sus archivos en Blob, si viven ahí). */
export async function borrarPieza(input: { orgId: string; projectId: string; pieceId: string }): Promise<boolean> {
  const filas = await db
    .delete(creativePieces)
    .where(
      and(
        eq(creativePieces.id, input.pieceId),
        eq(creativePieces.projectId, input.projectId),
        eq(creativePieces.orgId, input.orgId),
      ),
    )
    .returning({ url: creativePieces.url, metadata: creativePieces.metadata });
  const f = filas[0];
  if (!f) return false;
  const urls = [f.url, (f.metadata as { capas?: { base?: string } } | null)?.capas?.base].filter(
    (u): u is string => !!u && u.includes('blob.vercel-storage.com'),
  );
  if (urls.length && process.env.BLOB_READ_WRITE_TOKEN) {
    await import('@vercel/blob').then((m) => m.del(urls)).catch(() => undefined);
  }
  return true;
}

/** Ids de las piezas del proyecto (todas, o las de una red). */
export async function idsDePiezas(input: { orgId: string; projectId: string; red: string | null }): Promise<string[]> {
  const conds = [eq(creativePieces.projectId, input.projectId), eq(creativePieces.orgId, input.orgId)];
  if (input.red) conds.push(eq(creativePieces.red, input.red));
  const filas = await db.select({ id: creativePieces.id }).from(creativePieces).where(and(...conds));
  return filas.map((f) => f.id);
}
