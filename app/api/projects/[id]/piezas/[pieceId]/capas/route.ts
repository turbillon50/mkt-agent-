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
    // Editar a mano ES una corrección: la próxima vez sale así de entrada.
    const cambios: string[] = [];
    const a = r.antes as Record<string, unknown>;
    const d = r.capas as Record<string, unknown>;
    const nombres: Record<string, string> = { titular: 'titular', subtitulo: 'subtítulo', cta: 'botón', posicion: 'posición', tamano: 'tamaño', alineacion: 'alineación', logo: 'logo' };
    for (const k of Object.keys(nombres)) {
      if ((a[k] ?? null) !== (d[k] ?? null)) cambios.push(`${nombres[k]}: ${JSON.stringify(a[k] ?? null)} → ${JSON.stringify(d[k] ?? null)}`);
    }
    if (cambios.length) {
      const { guardarLeccion } = await import('@/src/autonomia/lecciones');
      await guardarLeccion({
        project: gate.ctx.project,
        kind: 'pieza_editada',
        queHizo: `${r.formato}${a.plantilla ? ` · plantilla ${a.plantilla}` : ''} · titular "${a.titular ?? ''}"`.slice(0, 500),
        queCorrigio: cambios.join('; ').slice(0, 800),
        refType: 'creative_piece',
        refId: pieceId,
        actor: gate.ctx.clerkUserId,
      }).catch(() => undefined);
    }
    const { antes: _a, ...resto } = r;
    return NextResponse.json({ ok: true, ...resto });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo.' }, { status: 400 });
  }
}
