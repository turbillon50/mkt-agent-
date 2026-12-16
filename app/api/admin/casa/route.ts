import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * La COPIA del conocimiento de la casa dentro de Gossip (Luis, 15-dic: "a Suite
 * y con copia a Gossip para que no se le olvide"). La carga el servidor de la
 * casa por lotes; se guarda como un "proyecto" especial (CASA) que el agente
 * consulta junto con el Cerebro del cliente.
 */
function autorizado(req: NextRequest): boolean {
  const esperado = process.env.SUITE_MCP_TOKEN ?? '';
  const llegó = req.headers.get('x-casa-token') ?? '';
  if (!esperado || llegó.length !== esperado.length) return false;
  return timingSafeEqual(Buffer.from(llegó), Buffer.from(esperado));
}

export async function POST(req: NextRequest) {
  if (!autorizado(req)) return NextResponse.json({ error: 'no' }, { status: 401 });
  const cuerpo = await req.json().catch(() => ({}));
  const piezas: Array<{ grupo?: string; titulo?: string; contenido?: string; fuente?: string }> = Array.isArray(cuerpo?.piezas)
    ? cuerpo.piezas.slice(0, 60)
    : [];
  const { guardarFuente, CASA } = await import('@/src/creative/cerebro');
  // Luis, 15-dic: la casa también le carga a Gossip el Cerebro de cada MARCA (V&LIVING,
  // Instance Labs…), no solo la biblioteca general. Con `proyecto` va a ese proyecto.
  let destino: { id: string; orgId: string } = CASA;
  let prefijo = 'casa';
  if (typeof cuerpo?.proyecto === 'string' && /^[0-9a-f-]{36}$/i.test(cuerpo.proyecto)) {
    const { db } = await import('@/src/db/client');
    const { campaigns } = await import('@/src/db/schema');
    const { eq } = await import('drizzle-orm');
    const [p] = await db.select({ id: campaigns.id, orgId: campaigns.orgId }).from(campaigns).where(eq(campaigns.id, cuerpo.proyecto)).limit(1);
    if (!p?.orgId) return NextResponse.json({ error: 'proyecto no existe' }, { status: 404 });
    destino = { id: p.id, orgId: p.orgId };
    prefijo = 'casa-marca';
  }
  let ok = 0;
  const errores: string[] = [];
  for (const p of piezas) {
    if (!p?.contenido || !p?.fuente) continue;
    try {
      const id = await guardarFuente(destino, {
        titulo: String(p.titulo ?? p.fuente).slice(0, 300),
        contenido: String(p.contenido),
        source: `${prefijo}:${p.fuente}`,
      });
      if (id) ok++;
    } catch (e) {
      errores.push(e instanceof Error ? e.message.slice(0, 120) : 'error');
    }
  }
  return NextResponse.json({ ok, errores: errores.slice(0, 3) });
}
