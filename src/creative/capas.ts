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

type Capas = { base: string; titular: string | null; cta: string | null };

export async function cambiarTextoDePieza(input: {
  orgId: string;
  projectId: string;
  pieceId: string;
  titular: string | null;
  cta: string | null;
}): Promise<{ url: string; capas: Capas }> {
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
  const formato = formatoPorId(pieza.formato);
  if (!formato) throw new Error('No reconozco el formato de esta pieza.');
  const kit = await getBrandKit(input.orgId, input.projectId).catch(() => null);
  const titular = input.titular?.trim() || null;
  const cta = input.cta?.trim() || null;
  const url = await recomponerTexto({ baseUrl: meta.capas.base, formato, kit, titular, cta });
  const capas: Capas = { base: meta.capas.base, titular, cta };
  await db
    .update(creativePieces)
    .set({ url, metadata: { ...(pieza.metadata ?? {}), capas }, updatedAt: new Date() } as never)
    .where(eq(creativePieces.id, pieza.id));
  return { url, capas };
}
