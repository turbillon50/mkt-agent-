import { NextRequest, NextResponse } from 'next/server';
import { apiProject } from '@/lib/project-access';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Las herramientas rápidas del Estudio con botón (sin pasar por el chat):
 * reel animado, carrusel, historia, cartel, ficha, anuncio A/B, presentación y voz.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const gate = await apiProject(id, { capability: 'operar' });
  if (!gate.ok) return gate.res;
  const b = await req.json().catch(() => ({}));
  const tipo = String(b?.tipo ?? '');
  const t = (x: unknown, n = 200) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, n) : null);
  const lista = (x: unknown) => (Array.isArray(x) ? x.map((v) => String(v).trim()).filter(Boolean).slice(0, 5) : []);
  const tema = t(b?.tema, 600) ?? t(b?.titular) ?? '';
  const { getBrandKit } = await import('@/src/creative/brand-kit');
  const kit = await getBrandKit(gate.ctx.orgId, id).catch(() => null);
  const project = gate.ctx.project;
  try {
    if (tipo === 'reel') {
      if (!t(b?.titular)) throw new Error('Escribe el titular del reel.');
      const { hacerReel } = await import('@/src/creative/reels');
      const r = await hacerReel({
        project, kit, red: 'instagram', tema: tema || t(b?.titular)!, titular: t(b?.titular, 90)!,
        subtitulo: t(b?.subtitulo), lista: lista(b?.lista), cta: t(b?.cta, 28), etiqueta: t(b?.etiqueta, 24),
        audioUrl: t(b?.audioUrl, 500), escena: t(b?.escena, 300),
      });
      return NextResponse.json({ ok: true, piezas: [{ id: r.id, url: r.url }] });
    }
    if (tipo === 'voz') {
      if (!t(b?.guion, 15000)) throw new Error('Escribe el guion que va a leer la voz.');
      const { hacerVoz } = await import('@/src/creative/video-audio');
      const r: any = await hacerVoz({ project, kit, texto: t(b?.guion, 15000)!, voz: t(b?.voz) ?? undefined, titulo: t(b?.titular) ?? undefined });
      return NextResponse.json({ ok: true, piezas: [{ id: r.id, url: r.url }], usd: r.usd });
    }
    if (!['carrusel', 'historia', 'anuncio', 'cartel', 'ficha', 'presentacion'].includes(tipo)) throw new Error('Tipo no válido.');
    if (!tema) throw new Error('Cuéntame de qué es la pieza.');
    const { hacerEnEstudio, presentacionEnPdf } = await import('@/src/creative/estudio');
    const { esRed } = await import('@/src/creative/specs');
    const red = String(b?.red ?? 'instagram').toLowerCase().replace(/^x$/, 'twitter');
    const laminas = Array.isArray(b?.laminas)
      ? b.laminas.map((l: any) => ({ titular: String(l?.titular ?? '').slice(0, 90), subtitulo: t(l?.subtitulo, 160) })).filter((l: any) => l.titular)
      : undefined;
    const r = await hacerEnEstudio({
      project, kit, tipo: tipo as never, red: (esRed(red) ? red : 'instagram') as never, tema,
      laminas: laminas?.length ? laminas : undefined,
      titular: t(b?.titular, 90), subtitulo: t(b?.subtitulo, 160), cta: t(b?.cta, 28),
      datos: lista(b?.datos),
      plantilla: (t(b?.plantilla) as never) ?? null,
    });
    let pdf: string | null = null;
    if (tipo === 'presentacion') pdf = await presentacionEnPdf(r.piezas.map((p) => p.url!).filter(Boolean), `${project.name} · ${tema}`.slice(0, 80)).catch(() => null);
    return NextResponse.json({ ok: true, piezas: r.piezas.map((p) => ({ id: p.id, url: p.url })), pdf, fallos: r.fallos });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No salió.' }, { status: 400 });
  }
}
