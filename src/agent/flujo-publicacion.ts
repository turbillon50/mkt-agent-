import 'server-only';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';
import { config } from '../config';
import type { Project, ProjectBrandKit } from '../db/schema';

/**
 * EL FLUJO DE PUBLICACIÓN (Mastra workflow). Luis, 15-dic: "fortalecer cómo se
 * hace una publicación". Ya no improvisa el modelo: siempre los mismos pasos.
 *   1. contexto  — Cerebro del proyecto + Suite + Mi negocio + tendencia y límites de la red
 *   2. texto     — gancho, copy, hashtags, CTA, titular (y láminas si es carrusel)
 *   3. pieza     — el Estudio la arma en capas
 *   4. revisión  — Gossip mira su propia pieza (Grok) y corrige el titular si no se lee
 * Termina en PROPUESTA: publicar es otro paso, con el sí del usuario.
 */
export const FORMATOS_FLUJO = ['post', 'carrusel', 'historia', 'anuncio', 'cartel', 'ficha'] as const;

const entrada = z.object({
  red: z.string(),
  tema: z.string(),
  formato: z.enum(FORMATOS_FLUJO),
  objetivo: z.string().optional(),
});

async function llm(sistema: string, usuario: string): Promise<string> {
  const r = await fetch(`${config.llm.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.llm.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.llm.modelAgent,
      temperature: 0.55,
      max_tokens: 1800,
      messages: [
        { role: 'system', content: sistema },
        { role: 'user', content: usuario },
      ],
    }),
  });
  const d: any = await r.json().catch(() => ({}));
  return String(d?.choices?.[0]?.message?.content ?? '');
}

function json<T>(t: string): T | null {
  const m = t.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as T;
  } catch {
    return null;
  }
}

export interface ResultadoFlujo {
  red: string;
  formato: string;
  copy: string;
  hashtags: string[];
  primerComentario: string | null;
  piezas: Array<{ id: string; url: string | null; angulo: string }>;
  revision: string;
  fuentes: string[];
}

export async function armarPublicacion(input: {
  project: Project;
  kit: ProjectBrandKit | null;
  red: string;
  tema: string;
  formato: (typeof FORMATOS_FLUJO)[number];
  objetivo?: string;
}): Promise<ResultadoFlujo> {
  const { project, kit } = input;

  const contexto = createStep({
    id: 'contexto',
    inputSchema: entrada,
    outputSchema: entrada.extend({ contexto: z.string(), fuentes: z.array(z.string()) }),
    execute: async ({ inputData }) => {
      const red = inputData.red.toLowerCase().replace('twitter', 'x');
      const [cerebro, suite, tendencia, cap, casa, lecciones, gustos] = await Promise.all([
        import('../creative/cerebro').then((m) => m.consultarCerebro(project, inputData.tema, 5)).catch(() => []),
        import('../suite/cliente')
          .then((m) => m.llamarSuite('conocimiento_buscar', { pregunta: `cómo publicar ${inputData.formato} en ${red}: ${inputData.tema}`, n: 4 }))
          .catch(() => null),
        import('../creative/tendencias').then((m) => m.tendenciaDeLaRed(red === 'x' ? 'twitter' : red)).catch(() => ''),
        import('../creative/capacidades-redes').then((m) => m.CAPACIDADES[red] ?? null),
        import('../creative/cerebro')
          .then((m) => m.consultarCasa(`${inputData.formato} para ${red}: gancho, copy y diseño. ${inputData.tema}`, 4))
          .catch(() => []),
        import('../autonomia/lecciones')
          .then(async (m) => m.leccionesComoTexto(await m.leccionesParecidas(project.id, `${inputData.formato} ${red} ${inputData.tema}`, 6)))
          .catch(() => ''),
        import('../autonomia/gustos').then(async (m) => m.gustosComoTexto(await m.gustosDelProyecto(project.id))).catch(() => ''),
      ]);
      const piezasSuite: any[] = (suite as any)?.piezas ?? [];
      const partes = [
        `MARCA: ${project.name}. Tono: ${kit?.tono ?? 'claro, cercano y profesional'}. Palabras prohibidas: ${(kit?.palabrasProhibidas ?? []).join(', ') || 'ninguna'}.`,
        cerebro.length ? `CEREBRO (fuente de verdad):\n${cerebro.map((c) => `- ${c.titulo ?? ''}: ${c.texto.slice(0, 700)}`).join('\n')}` : 'CEREBRO: vacío; no inventes datos concretos (precios, direcciones, cifras).',
        piezasSuite.length ? `CÓMO SE HACE EN LA CASA:\n${piezasSuite.map((p) => `- ${p.titulo}: ${String(p.contenido).slice(0, 500)}`).join('\n')}` : '',
        casa.length ? `MÉTODO (biblioteca de la casa):\n${casa.map((c) => `- ${c.titulo ?? ''}: ${c.texto.slice(0, 600)}`).join('\n')}` : '',
        tendencia ? `TENDENCIA DE ${red.toUpperCase()}: ${tendencia}` : '',
        lecciones ? `LO QUE YA TE CORRIGIERON EN ESTE PROYECTO (obedécelo de entrada):\n${lecciones}` : '',
        gustos ? `LO QUE APRUEBAN Y LO QUE TIRAN (por acomodo): ${gustos}` : '',
        cap ? `LO QUE ACEPTA ${cap.nombre}: ${cap.limites.join(' ')} No se puede: ${cap.noSePuede.join(' ')}` : '',
      ].filter(Boolean);
      return {
        ...inputData,
        contexto: partes.join('\n\n').slice(0, 9000),
        fuentes: [...cerebro.map((c) => c.titulo ?? 'Cerebro'), ...piezasSuite.map((p) => `Suite: ${p.titulo}`)].slice(0, 8),
      };
    },
  });

  const texto = createStep({
    id: 'texto',
    inputSchema: entrada.extend({ contexto: z.string(), fuentes: z.array(z.string()) }),
    outputSchema: z.object({ datos: z.any(), fuentes: z.array(z.string()) }),
    execute: async ({ inputData }) => {
      const pideLaminas = inputData.formato === 'carrusel';
      const pideVariantes = inputData.formato === 'anuncio';
      const sistema = `Eres el director creativo de Gossip. Escribes en español de México, con gancho, claro y sin relleno. Respetas el contexto como fuente de verdad: NO inventes precios, direcciones ni cifras que no estén ahí. Contesta SOLO un JSON válido.`;
      const usuario = `${inputData.contexto}

ENCARGO: ${inputData.formato} para ${inputData.red} sobre: ${inputData.tema}${inputData.objetivo ? `. Objetivo: ${inputData.objetivo}` : ''}.
Devuelve este JSON:
{"titular":"máx 6 palabras, gancho","subtitulo":"máx 12 palabras o null","cta":"máx 3 palabras","copy":"el texto del post adaptado a ${inputData.red} (primera línea = gancho)","hashtags":["3 a 5 sin #"],"primerComentario":"opcional o null"${pideLaminas ? ',"laminas":[{"titular":"máx 6 palabras","subtitulo":"máx 14 palabras","escena":"qué se ve en la foto"}] (5 láminas: portada, 3 de valor, cierre con CTA)' : ''}${pideVariantes ? ',"variantes":[{"titular":"…","subtitulo":"…","cta":"…"}] (3 ángulos distintos: beneficio, urgencia, prueba social)' : ''}${inputData.formato === 'ficha' || inputData.formato === 'cartel' ? ',"datos":["2 a 4 datos cortos del contexto: precio, fecha, lugar, m²…"]' : ''}}`;
      let datos = json<Record<string, any>>(await llm(sistema, usuario));
      if (!datos?.titular) datos = json<Record<string, any>>(await llm(sistema, usuario + '\nSOLO el JSON, nada más.'));
      if (!datos?.titular) throw new Error('No pude escribir el texto de la publicación.');
      return { datos, fuentes: inputData.fuentes };
    },
  });

  const pieza = createStep({
    id: 'pieza',
    inputSchema: z.object({ datos: z.any(), fuentes: z.array(z.string()) }),
    outputSchema: z.object({ datos: z.any(), fuentes: z.array(z.string()), piezas: z.array(z.any()) }),
    execute: async ({ inputData }) => {
      const d = inputData.datos;
      const { hacerEnEstudio } = await import('../creative/estudio');
      const { esRed } = await import('../creative/specs');
      const redSlug = input.red.toLowerCase() === 'x' ? 'twitter' : input.red.toLowerCase();
      const tipo = input.formato === 'post' ? 'ficha' : input.formato;
      const r = await hacerEnEstudio({
        project,
        kit,
        tipo: tipo as never,
        red: (esRed(redSlug) ? redSlug : 'instagram') as never,
        tema: input.tema,
        laminas: d.laminas,
        variantes: d.variantes,
        titular: d.titular,
        subtitulo: d.subtitulo,
        cta: d.cta,
        datos: d.datos,
      });
      return {
        datos: d,
        fuentes: inputData.fuentes,
        piezas: r.piezas.map((p) => ({
          id: p.id,
          url: p.url,
          angulo: String((p.metadata as any)?.angulo ?? ''),
          calidad: (p.metadata as any)?.calidad ?? null,
        })),
      };
    },
  });

  const revision = createStep({
    id: 'revision',
    inputSchema: z.object({ datos: z.any(), fuentes: z.array(z.string()), piezas: z.array(z.any()) }),
    outputSchema: z.object({ datos: z.any(), fuentes: z.array(z.string()), piezas: z.array(z.any()), revision: z.string() }),
    execute: async ({ inputData }) => {
      const primera = inputData.piezas[0];
      if (!primera?.url) return { ...inputData, revision: 'Sin imagen que revisar.' };
      const reglas = inputData.piezas
        .map((p: any, i: number) => (p.calidad && !p.calidad.cumple ? `Pieza ${i + 1}: ${p.calidad.fallas.join('; ')}` : null))
        .filter(Boolean);
      const lineaReglas = reglas.length ? `Reglas medibles por revisar: ${reglas.join(' | ')}.` : 'Reglas medibles: todas cumplen (contraste, tamaño, largo del titular, cobertura del texto).';
      try {
        const { verConGrok } = await import('../../lib/grok-vision');
        const r = await fetch(primera.url);
        const bytes = Buffer.from(await r.arrayBuffer());
        const visto = await verConGrok({
          imagenes: [{ bytes, mime: r.headers.get('content-type') || 'image/jpeg' }],
          instruccion:
            'Eres control de calidad de una agencia. Revisa esta pieza para redes. Contesta SOLO JSON: {"ok":true|false,"legible":true|false,"texto_inventado_en_foto":true|false,"problemas":["…"],"titular_mas_corto":"si el titular no se lee bien, uno de máx 5 palabras; si no, null"}',
        });
        const v = json<{ ok?: boolean; legible?: boolean; texto_inventado_en_foto?: boolean; problemas?: string[]; titular_mas_corto?: string | null }>(visto);
        if (v && (v.legible === false) && v.titular_mas_corto && primera.id) {
          const { cambiarTextoDePieza } = await import('../creative/capas');
          const nuevo = await cambiarTextoDePieza({
            orgId: project.orgId,
            projectId: project.id,
            pieceId: primera.id,
            titular: v.titular_mas_corto,
            cta: inputData.datos?.cta ?? null,
          }).catch(() => null);
          if (nuevo) inputData.piezas[0] = { ...primera, url: nuevo.url };
          return { ...inputData, revision: `${lineaReglas} La revisé y acorté el titular a «${v.titular_mas_corto}» para que se lea. ${(v.problemas ?? []).join(' ')}`.trim() };
        }
        return {
          ...inputData,
          revision: `${lineaReglas} ${v?.ok === false || (v?.problemas?.length ?? 0) > 0 ? `Vista: ${(v?.problemas ?? []).join(' ')}` : 'Vista: se lee bien y respeta la marca.'}`,
        };
      } catch {
        return { ...inputData, revision: 'No pude revisarla con la vista; échale un ojo.' };
      }
    },
  });

  const flujo = createWorkflow({
    id: 'publicacion',
    inputSchema: entrada,
    outputSchema: z.object({ datos: z.any(), fuentes: z.array(z.string()), piezas: z.array(z.any()), revision: z.string() }),
  })
    .then(contexto)
    .then(texto)
    .then(pieza)
    .then(revision)
    .commit();

  const run = await (flujo as any).createRun();
  const res = await run.start({ inputData: { red: input.red, tema: input.tema, formato: input.formato, objetivo: input.objetivo } });
  if (res?.status !== 'success') {
    const err = res?.error?.message ?? Object.values(res?.steps ?? {}).map((s: any) => s?.error?.message ?? s?.error).filter(Boolean)[0];
    throw new Error(String(err ?? 'El flujo de publicación no terminó.'));
  }
  const out = res.result;
  const d = out.datos ?? {};
  return {
    red: input.red,
    formato: input.formato,
    copy: String(d.copy ?? ''),
    hashtags: Array.isArray(d.hashtags) ? d.hashtags.map((h: string) => String(h).replace(/^#/, '')) : [],
    primerComentario: d.primerComentario ?? null,
    piezas: out.piezas,
    revision: out.revision,
    fuentes: out.fuentes,
  };
}
