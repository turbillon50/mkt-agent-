import { NextRequest, NextResponse } from 'next/server';
import { apiProject } from '@/lib/project-access';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

/**
 * Alimentar el Cerebro: archivos ya subidos a Blob (PDF, Word, Excel,
 * PowerPoint, fotos, texto) y links de páginas. Gossip los lee y los guarda
 * como fuente de verdad del proyecto.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'operar' });
  if (!gate.ok) return gate.res;
  const project = gate.ctx.project;
  const cuerpo = await req.json().catch(() => ({}));
  const archivos: Array<{ nombre: string; url: string; mime: string; size: number }> = Array.isArray(cuerpo?.archivos)
    ? cuerpo.archivos.slice(0, 20)
    : [];
  const links: string[] = Array.isArray(cuerpo?.links)
    ? cuerpo.links.map((l: unknown) => String(l).trim()).filter(Boolean).slice(0, 6)
    : [];

  const { leerAdjunto } = await import('@/src/assistant/lectura');
  const { guardarFuente } = await import('@/src/creative/cerebro');
  const resultados: Array<{ nombre: string; ok: boolean; nota: string | null }> = [];

  for (const a of archivos) {
    if (!a?.url?.startsWith('https://') || !a?.nombre) continue;
    try {
      const l = await leerAdjunto({ nombre: a.nombre, url: a.url, mime: a.mime || '', size: Number(a.size) || 0 });
      if (l.estado === 'leido' && l.texto) {
        await guardarFuente(project, { titulo: a.nombre, contenido: l.texto, source: a.url });
        resultados.push({ nombre: a.nombre, ok: true, nota: l.nota });
      } else {
        resultados.push({ nombre: a.nombre, ok: false, nota: l.nota ?? 'No lo pude leer.' });
      }
    } catch (e) {
      resultados.push({ nombre: a.nombre, ok: false, nota: e instanceof Error ? e.message : 'No lo pude leer.' });
    }
  }

  let kit: string[] = [];
  if (links.length) {
    const { aprenderDeSitios } = await import('@/src/creative/sitio');
    const quien = ((gate.ctx.user as { email?: string | null })?.email ?? null) as string | null;
    const r = await aprenderDeSitios(project, links, quien);
    kit = r.kit;
    for (const l of r.leidos) resultados.push({ nombre: l.titulo ?? l.url, ok: true, nota: null });
    for (const e of r.errores) resultados.push({ nombre: 'Link', ok: false, nota: e });
  }

  return NextResponse.json({ resultados, kit });
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'operar' });
  if (!gate.ok) return gate.res;
  const cuerpo = await req.json().catch(() => ({}));
  const { borrarFuente } = await import('@/src/creative/cerebro');
  const ok = await borrarFuente(gate.ctx.project, String(cuerpo?.id ?? ''));
  return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: 'No encontré esa fuente.' }, { status: 404 });
}

/** Lo que hay en el Cerebro de este proyecto (sin el contenido completo). */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'ver' });
  if (!gate.ok) return gate.res;
  const { fuentesDelProyecto } = await import('@/src/creative/cerebro');
  const filas = await fuentesDelProyecto(gate.ctx.project);
  return NextResponse.json({
    fuentes: filas.map((k) => ({ id: k.id, titulo: k.title, fuente: k.source, creado: k.createdAt, largo: k.content.length })),
  });
}
