/**
 * La llamada cruda al modelo de imagen de Gemini.
 *
 * Vive en `src/` y NO lleva `import 'server-only'` (corrida 6). Lo llevaba
 * cuando estaba en `lib/`, y eso lo hacía inservible para las pruebas y los
 * scripts de tsx, que corren fuera de Next: `server-only` revienta en cuanto
 * alguien lo importa desde ahí. Es la misma razón por la que `src/composio`,
 * `src/channels` y `src/projects` viven en `src/`.
 *
 * La protección no se pierde: quien lo use desde una pantalla lo importa por
 * `lib/gemini-image`, que sí conserva el candado.
 */
// 2.5-flash-image se apaga el 2-oct-2026 (aviso oficial de Google). Configurable por env para migrar sin redeploy de código.
const MODEL = process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image';

export type GeneratedImage = {
  dataUrl: string;
  mimeType: string;
};

/**
 * Genera una imagen real con Gemini (gemini-3.1-flash-image / "Nano Banana 2").
 * Devuelve un data URL listo para <img src> o para guardar en metadata del chat.
 *
 * `aspectRatio` (corrida 6) le pide a Gemini el lienzo de la red. Lo acepta,
 * pero no lo cumple al píxel: pidiéndole `4:5` devolvió 896 × 1152, que es 7:9
 * (medido 16-sep-2026). Por eso el motor de piezas SIEMPRE recorta después al
 * tamaño exacto de la spec — la red sí cuenta los píxeles.
 */
export async function generateImage(
  prompt: string,
  opts: { aspectRatio?: string } = {},
): Promise<GeneratedImage> {
  // 15-dic-2026: la llave de Gemini quedó muerta (cuenta de servicio borrada).
  // Si hay llave de xAI, las imágenes salen con Grok Imagine (0.02 USD c/u).
  if (process.env.XAI_API_KEY) return generarConGrok(prompt, opts);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada.');
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        ...(opts.aspectRatio
          ? { generationConfig: { imageConfig: { aspectRatio: opts.aspectRatio } } }
          : {}),
      }),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini image error ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const imagePart = parts.find((p: any) => p?.inlineData?.data);

  if (!imagePart) {
    const textPart = parts.find((p: any) => typeof p?.text === 'string');
    throw new Error(
      textPart?.text
        ? `Gemini no generó imagen, respondió: ${textPart.text.slice(0, 200)}`
        : 'Gemini no devolvió ninguna imagen.',
    );
  }

  const mimeType = imagePart.inlineData.mimeType || 'image/png';
  const base64 = imagePart.inlineData.data as string;
  return { dataUrl: `data:${mimeType};base64,${base64}`, mimeType };
}

/** Grok Imagine (xAI). Acepta los mismos aspectos que pide la spec de cada red. */
async function generarConGrok(prompt: string, opts: { aspectRatio?: string }): Promise<GeneratedImage> {
  // Grok no tiene 4:5 ni 5:4: se pide el más cercano (3:4 / 4:3) y el motor
  // recorta después al píxel exacto de la red, como ya hacía con Gemini.
  const cercano: Record<string, string> = { '4:5': '3:4', '5:4': '4:3', '1.91:1': '2:1' };
  const validos = new Set(['1:1', '3:4', '4:3', '9:16', '16:9', '2:3', '3:2', '2:1', '1:2', '21:9']);
  const pedido = opts.aspectRatio ? cercano[opts.aspectRatio] ?? opts.aspectRatio : '1:1';
  const aspecto = validos.has(pedido) ? pedido : 'auto';
  const res = await fetch('https://api.x.ai/v1/images/generations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.XAI_API_KEY}` },
    body: JSON.stringify({
      model: process.env.XAI_IMAGE_MODEL || 'grok-imagine-image',
      // El texto lo pone Gossip encima (capa 2): la imagen base va limpia.
      prompt: promptLimpioParaGrok(prompt),
      n: 1,
      aspect_ratio: aspecto,
      response_format: 'b64_json',
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Grok image error ${res.status}: ${t.slice(0, 300)}`);
  }
  const d = await res.json();
  const b64 = d?.data?.[0]?.b64_json as string | undefined;
  if (!b64) throw new Error('Grok no devolvió ninguna imagen.');
  const mimeType = b64.startsWith('/9j/') ? 'image/jpeg' : 'image/png';
  return { dataUrl: `data:${mimeType};base64,${b64}`, mimeType };
}

/**
 * Grok toma al pie de la letra todo lo que huela a "diseño" (guías, tendencias,
 * nombre de la marca) y pinta un cartel con letras inventadas. Para la capa 1
 * se le pasa SOLO la escena: qué se ve, la dirección visual y los colores.
 */
function promptLimpioParaGrok(prompt: string): string {
  const lineas = prompt.split('\n');
  const de = (pref: string) => lineas.find((l) => l.startsWith(pref))?.slice(pref.length).trim() ?? '';
  const escena = de('Encargo:').replace(/["“”«»]/g, '');
  const direccion = de('Dirección visual').replace(/^[^:]*:/, '').trim();
  const colores = lineas.find((l) => /#[0-9a-f]{6}/i.test(l))?.match(/#[0-9a-f]{6}/gi)?.slice(0, 3).join(', ') ?? '';
  return [
    'Photorealistic background photograph for a social media post. It is a PHOTO, not a poster, not a flyer, not a graphic design.',
    escena ? `Subject and scene (do not write these words, just depict the idea): ${escena}` : '',
    direccion ? `Visual direction: ${direccion}` : '',
    colores ? `Subtle color accents inspired by ${colores}.` : '',
    'Leave calm, even negative space where a headline will be added later by another tool.',
    'ABSOLUTELY NO text, letters, words, numbers, logos, signs, labels, captions or watermarks anywhere in the image. Screens and paper must be blank or blurred.',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3500);
}
