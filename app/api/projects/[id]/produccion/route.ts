import { NextRequest, NextResponse } from 'next/server';
import { apiProject } from '@/lib/project-access';

export const runtime = 'nodejs';
export const maxDuration = 120;

/** Producciones del proyecto (anuncios con voz hechos en el motor del estudio). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id);
  if (!gate.ok) return gate.res;
  const { listarProducciones, motorListo, REDES_PRODUCCION, VOCES } = await import('@/src/estudio/motor');
  return NextResponse.json({
    listo: motorListo(),
    redes: REDES_PRODUCCION,
    voces: VOCES,
    producciones: await listarProducciones(gate.ctx.orgId, id).catch(() => []),
  });
}

/** Arranca una producción: escribe el guion por tomas y se para a que lo revises. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'operar' });
  if (!gate.ok) return gate.res;
  const b = await req.json().catch(() => ({}));
  const peticion = typeof b?.peticion === 'string' ? b.peticion.trim() : '';
  if (peticion.length < 8) return NextResponse.json({ error: 'Cuéntame qué quieres producir (una o dos frases).' }, { status: 400 });
  try {
    const { getBrandKit } = await import('@/src/creative/brand-kit');
    const { crearProduccion } = await import('@/src/estudio/motor');
    const kit = await getBrandKit(gate.ctx.orgId, id).catch(() => null);
    const r = await crearProduccion({
      project: gate.ctx.project,
      kit,
      peticion,
      redes: Array.isArray(b?.redes) ? b.redes.map(String) : ['ig_reel'],
      duracion: Number(b?.duracion) || 15,
      voz: typeof b?.voz === 'string' ? b.voz : null,
      musicaIa: Boolean(b?.musicaIa),
      revisarGuion: b?.revisarGuion !== false,
    });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No arrancó.' }, { status: 400 });
  }
}
