/**
 * Los ojos de Gossip cuando no hay Gemini (15-dic-2026: la llave de Gemini
 * murió). Grok mira imágenes por la API de xAI; se le mandan en base64 para no
 * depender de que la liga sea pública.
 */
const MODELO = process.env.XAI_VISION_MODEL || 'grok-4.20-0309-non-reasoning';

export function grokVeListo(): boolean {
  return Boolean(process.env.XAI_API_KEY);
}

export async function verConGrok(params: {
  imagenes: Array<{ bytes?: Buffer; dataUrl?: string; mime?: string }>;
  instruccion: string;
}): Promise<string> {
  const llave = process.env.XAI_API_KEY;
  if (!llave) throw new Error('No tengo con qué mirar imágenes (falta XAI_API_KEY).');
  const partes: unknown[] = [{ type: 'text', text: params.instruccion }];
  for (const im of params.imagenes.slice(0, 8)) {
    const url = im.dataUrl ?? `data:${im.mime || 'image/jpeg'};base64,${im.bytes!.toString('base64')}`;
    partes.push({ type: 'image_url', image_url: { url, detail: 'high' } });
  }
  const r = await fetch('https://api.x.ai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${llave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODELO,
      max_tokens: 4000,
      temperature: 0.1,
      messages: [{ role: 'user', content: partes }],
    }),
  });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error?.message || d?.error || `Grok no pudo mirar la imagen (${r.status}).`);
  const texto = String(d?.choices?.[0]?.message?.content ?? '').trim();
  if (!texto) throw new Error('Grok no regresó nada al mirar la imagen.');
  return texto;
}
