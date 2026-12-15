import 'server-only';

/**
 * La línea de Gossip a la V Business Suite (MCP de la casa), solo lectura y
 * con permiso de reportar únicamente en la oficina del Estudio (DIV-007).
 * Luis, 15-dic: "cargarle todo lo de la Suite".
 */
export function suiteLista(): boolean {
  return Boolean(process.env.SUITE_MCP_TOKEN);
}

export async function llamarSuite(nombre: string, args: Record<string, unknown>): Promise<unknown> {
  const url = process.env.SUITE_MCP_URL || 'https://mcp.mindcontextia.one/mcp';
  const tok = process.env.SUITE_MCP_TOKEN;
  if (!tok) throw new Error('Gossip no tiene línea con la Suite (falta SUITE_MCP_TOKEN).');
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tok}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name: nombre, arguments: args } }),
    signal: AbortSignal.timeout(45_000),
  });
  let cuerpo = await r.text();
  // Por si contesta en SSE.
  if (cuerpo.startsWith('event:') || cuerpo.includes('\ndata:')) {
    const linea = cuerpo.split('\n').find((l) => l.startsWith('data:'));
    cuerpo = linea ? linea.slice(5).trim() : cuerpo;
  }
  const d: any = JSON.parse(cuerpo);
  if (d.error) throw new Error(d.error.message || 'La Suite no contestó.');
  const texto = d.result?.content?.map((c: { text?: string }) => c.text ?? '').join('\n') ?? '';
  if (d.result?.isError) throw new Error(texto.slice(0, 300) || 'La Suite marcó error.');
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

/** Reglas de la casa que aplican a TODO lo que hace Gossip (vigentes al 15-dic-2026). */
export const REGLAS_DE_LA_CASA = `## Reglas de la casa (Instance Labs / V Business Suite) — mandan sobre cualquier manual viejo
- Colores: paleta sobria (oscuro, blancos/neutros y UN acento de marca). Prohibidos los colores lúcidos o neón y los champán, café, arena y tierra.
- Fotos reales, no caricaturas ni ilustración genérica; nada que delate "hecho con IA" (texto inventado, manos raras, letras deformes).
- Logo: el oficial, sin redibujar ni deformar; entre 8% y 12% del ancho, con margen de protección; nunca sobre caras ni en el tercio inferior de un 9:16.
- Nada de logos de una sola letra. Tono de cada marca según su Mi negocio; si no hay, español de México claro y profesional.
- Medidas maestras: 1080×1350 (4:5) feed, 1080×1920 (9:16) historia/reel, 1080×1080 (1:1), X 1600×900.
- Entregar EXACTAMENTE lo pedido; si crees que hay algo mejor, propónlo aparte, no lo cambies tú.
- No afirmar cifras, avances ni datos que no estén en el Cerebro o la Suite. Lo que no sepas, dilo.`;
