import { NextRequest, NextResponse } from 'next/server';
import { apiProject } from '@/lib/project-access';

export const runtime = 'nodejs';

/**
 * Cambia la CAPA DE TEXTO de una pieza: misma imagen, nuevo titular y CTA.
 * No vuelve a generar la imagen. Devuelve la nueva URL.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string; pieceId: string }> }) {
  const { id, pieceId } = await ctx.params;
  const gate = await apiProject(id, { capability: 'operar' });
  if (!gate.ok) return gate.res;
  const body = await req.json().catch(() => ({}));
  const { cambiarTextoDePieza } = await import('@/src/creative/capas');
  try {
    const r = await cambiarTextoDePieza({
      orgId: gate.ctx.orgId,
      projectId: id,
      pieceId,
      titular: typeof body?.titular === 'string' ? body.titular : null,
      cta: typeof body?.cta === 'string' ? body.cta : null,
      estilo: {
        subtitulo: typeof body?.subtitulo === 'string' ? body.subtitulo : undefined,
        posicion: ['arriba', 'centro', 'abajo'].includes(body?.posicion) ? body.posicion : undefined,
        tamano: ['chico', 'normal', 'grande'].includes(body?.tamano) ? body.tamano : undefined,
        alineacion: ['izquierda', 'centro'].includes(body?.alineacion) ? body.alineacion : undefined,
        logo: typeof body?.logo === 'boolean' ? body.logo : undefined,
      },
    });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo.' }, { status: 400 });
  }
}
