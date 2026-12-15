import { NextResponse } from 'next/server';
import { apiProject } from '@/lib/project-access';

export const runtime = 'nodejs';

/** Las redes del proyecto conectadas por Upload-Post. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'ver' });
  if (!gate.ok) return gate.res;
  const { redesConectadas, uploadPostListo } = await import('@/src/channels/uploadpost');
  try {
    return NextResponse.json({ listo: uploadPostListo(), redes: await redesConectadas(id) });
  } catch (e) {
    return NextResponse.json({ listo: uploadPostListo(), redes: {}, error: e instanceof Error ? e.message : 'error' });
  }
}

/** Abre la pantalla para conectar redes (liga firmada de 48 h). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'conectar' });
  if (!gate.ok) return gate.res;
  const { ligaParaConectar } = await import('@/src/channels/uploadpost');
  const cuerpo = await req.json().catch(() => ({}));
  const red = typeof cuerpo?.red === 'string' ? cuerpo.red : null;
  let logo: string | null = null;
  try {
    const { getBrandKit } = await import('@/src/creative/brand-kit');
    const kit: any = await getBrandKit(gate.ctx.orgId, id);
    logo = kit?.logoUrl ?? null;
  } catch {
    logo = null;
  }
  try {
    return NextResponse.json({ url: await ligaParaConectar(gate.ctx.project, logo, red) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo abrir la conexión.' }, { status: 400 });
  }
}

/** Quita una sola red del proyecto. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'conectar' });
  if (!gate.ok) return gate.res;
  const { desconectarRed } = await import('@/src/channels/uploadpost');
  const cuerpo = await req.json().catch(() => ({}));
  try {
    await desconectarRed(gate.ctx.project, String(cuerpo?.red ?? ''));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo quitar.' }, { status: 400 });
  }
}
