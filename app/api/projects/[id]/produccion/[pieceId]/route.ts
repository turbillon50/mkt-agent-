import { NextRequest, NextResponse } from 'next/server';
import { apiProject } from '@/lib/project-access';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string; pieceId: string }> }) {
  const { id, pieceId } = await ctx.params;
  const gate = await apiProject(id);
  if (!gate.ok) return gate.res;
  try {
    const { verProduccion } = await import('@/src/estudio/motor');
    return NextResponse.json(await verProduccion(gate.ctx.orgId, id, pieceId));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No la encontré.' }, { status: 404 });
  }
}

/** guion (guardar cambios) · producir · rehacer-toma {n} · remontar */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; pieceId: string }> }) {
  const { id, pieceId } = await ctx.params;
  const gate = await apiProject(id, { capability: 'operar' });
  if (!gate.ok) return gate.res;
  const b = await req.json().catch(() => ({}));
  const accion = b?.accion;
  if (!['guion', 'producir', 'rehacer-toma', 'remontar'].includes(accion)) {
    return NextResponse.json({ error: 'acción no válida' }, { status: 400 });
  }
  try {
    const { accionProduccion } = await import('@/src/estudio/motor');
    return NextResponse.json(await accionProduccion(gate.ctx.orgId, id, pieceId, accion, { guion: b?.guion, n: Number(b?.n) }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo.' }, { status: 400 });
  }
}
