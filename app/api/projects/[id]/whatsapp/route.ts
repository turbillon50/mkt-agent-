import { NextResponse } from 'next/server';
import { apiProject } from '@/lib/project-access';
import { currentUserIsAdmin } from '@/lib/admin';

export const runtime = 'nodejs';

/** La línea de WhatsApp del proyecto (wuapi) y, para el admin, las que hay. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'ver' });
  if (!gate.ok) return gate.res;
  const w = await import('@/src/channels/wuapi');
  const admin = await currentUserIsAdmin();
  try {
    const linea = await w.lineaDelProyecto(gate.ctx.project);
    const disponibles = admin ? await w.lineasDisponibles() : [];
    return NextResponse.json({
      listo: w.wuapiListo(),
      nuevasPermitidas: w.nuevasLineasPermitidas(),
      admin,
      linea: linea ? { ...linea, qr: linea.estado === 'ready' ? null : linea.qr } : null,
      disponibles: disponibles.map(({ qr: _q, ...l }) => l),
    });
  } catch (e) {
    return NextResponse.json({ listo: w.wuapiListo(), linea: null, error: e instanceof Error ? e.message : 'error' });
  }
}

/** ligar (admin, línea existente) · nueva (QR, si está permitido) · desligar. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'conectar' });
  if (!gate.ok) return gate.res;
  const cuerpo = await req.json().catch(() => ({}));
  const w = await import('@/src/channels/wuapi');
  const quien = gate.ctx.user?.email ?? 'alguien del equipo';
  try {
    if (cuerpo.accion === 'ligar') {
      if (!(await currentUserIsAdmin())) {
        return NextResponse.json({ error: 'Solo la agencia liga líneas existentes.' }, { status: 403 });
      }
      return NextResponse.json({ linea: await w.ligarLinea(gate.ctx.project, String(cuerpo.accountId), quien) });
    }
    if (cuerpo.accion === 'nueva') {
      return NextResponse.json({ linea: await w.nuevaLinea(gate.ctx.project, quien) });
    }
    if (cuerpo.accion === 'desligar') {
      await w.desligarLinea(gate.ctx.project, quien);
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: 'Acción desconocida.' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo.' }, { status: 400 });
  }
}
