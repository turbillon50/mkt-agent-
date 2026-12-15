/**
 * Las herramientas del Asistente, ATADAS a un proyecto.
 *
 * No es un registro global de tools como hasta la corrida 5: es una FÁBRICA.
 * `toolsParaProyecto(ctx)` devuelve el juego de herramientas con el proyecto
 * ya cerrado dentro de cada una. El modelo nunca escribe un `projectId`, así
 * que nunca puede escribir el del cliente de al lado.
 *
 * La otra regla que se cumple sola por construcción: toda identidad de canal
 * es `composioUserId(project.id)`. Ninguna tool de aquí llama a la API de un
 * proveedor con un token del entorno — todas salen por `src/channels`, que es
 * la única puerta y que ya usa la cuenta del proyecto.
 *
 * Y una tercera, del issue: `generarTextoDePost` SIEMPRE ofrece la pieza. No es
 * cortesía — un post sin imagen rinde la mitad, y el usuario no siempre sabe
 * que se la podemos hacer.
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { knowledge, posts } from '../db/schema';
import { remember, recall } from '../memory/index';
import { buscarDiseno } from '../design/knowledge';
import {
  CANALES_DE_PUBLICACION,
} from '../channels/index';
import { generarPiezas, generarConHiggsfield } from '../creative/engine';
import { guardarLote, guardarUna, piezaAprobadaDe } from '../creative/repo';
import { elegirFormato, esRed, formatosDe, RED_LABEL, REDES, specEnPalabras } from '../creative/specs';
import { palabrasProhibidasEn } from '../creative/brand-kit';
import { generatePost } from '../generator';
import { publishForProject } from '../publishing/service';
import { readUrl, search } from '../jina';
import { sendViaBridge } from '../whatsapp/bridge';
import { insertMessage } from '../whatsapp/repo';
import { whatsappHabilitado, WHATSAPP_APAGADO } from '../banderas';
import type { AgentContext } from './project-context';

/** El canal por el que se publica en cada red que Gossip sabe publicar. */
const TOOLKIT_DE_RED: Record<string, string> = {
  facebook: 'facebook',
  instagram: 'instagram',
  linkedin: 'linkedin',
  twitter: 'twitter',
  tiktok: 'tiktok',
  youtube: 'youtube',
  // Estado de WhatsApp de la línea del proyecto (wuapi). Acepta la pieza de
  // cualquier red: un vertical de historia o reel queda perfecto ahí.
  whatsapp: 'whatsapp',
};

const REDES_PUBLICABLES = z.enum([
  'facebook',
  'instagram',
  'linkedin',
  'twitter',
  'tiktok',
  'youtube',
  'whatsapp',
]);

function soloOperadores(ctx: AgentContext, que: string): void {
  if (!ctx.puedeOperar) {
    throw new Error(
      `Quien te está hablando no tiene permiso para ${que} en ${ctx.project.name}. Díselo y ofrécele avisarle a quien manda en el proyecto.`,
    );
  }
}

export function toolsParaProyecto(ctx: AgentContext) {
  const { project, orgId } = ctx;

  // -------------------------------------------------------------- contenido
  const generarTextoDePost = createTool({
    id: 'generar-texto-de-post',
    /**
     * Esta descripción decía "ofrécesela al usuario con esas palabras ANTES de
     * publicar nada". Eso convertía cada publicación en tres turnos —la QA lo
     * midió: 8.8 s pidiendo permiso, 16.7 s enseñando piezas, 6.3 s
     * publicando— aunque el usuario hubiera escrito "hazlo ya, sin preguntarme
     * nada más".
     *
     * La oferta sigue existiendo porque un post sin imagen rinde la mitad. Lo
     * que se va es la ORDEN de esperar: quien ya dijo que no quiere que le
     * pregunten, no quiere que le pregunten.
     */
    description:
      'Escribe el texto de UNA publicación para una red, con la voz de la marca de este proyecto. Devuelve el texto y, aparte, una oferta de hacerle la imagen. Ofrécela cuando el usuario no haya dicho ya que quiere publicar de una vez; si pidió publicar ya, publica y menciona la imagen después.',
    inputSchema: z.object({
      red: REDES_PUBLICABLES,
      tema: z.string().min(3).describe('De qué va la publicación.'),
      angulo: z.string().optional().describe('El enfoque o el gancho, si el usuario lo dijo.'),
    }),
    outputSchema: z.object({
      texto: z.string(),
      ofreceImagen: z.string(),
      medidas: z.string(),
    }),
    execute: async (input) => {
      const plataforma =
        input.red === 'facebook' ? 'meta' : input.red === 'instagram' ? 'instagram' : input.red === 'linkedin' ? 'linkedin' : 'twitter';
      const texto = await generatePost({
        platform: plataforma as never,
        topic: input.tema,
        angle: input.angulo,
        brand: {
          name: project.name,
          voice: project.brandVoice,
          topics: (project.brandTopics ?? '')
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean),
          language: project.brandLanguage,
        },
      });

      const prohibidas = palabrasProhibidasEn(ctx.kit, texto);
      const formato = elegirFormato(input.red as never);

      return {
        texto: prohibidas.length
          ? `${texto}\n\n(Ojo: aquí se me colaron palabras que la marca tiene prohibidas — ${prohibidas.join(', ')}. Dime y lo reescribo.)`
          : texto,
        ofreceImagen:
          input.red === 'instagram'
            ? '¿Le hago la imagen? Instagram no deja publicar sin una.'
            : '¿Le hago la imagen? Te doy tres opciones con los colores de tu marca.',
        medidas: `${formato.label}: ${formato.ancho} × ${formato.alto} px.`,
      };
    },
  });

  const hacerPieza = createTool({
    id: 'hacer-pieza',
    description:
      'Hace la PIEZA GRÁFICA de una publicación: elige el formato que pide la red, genera la imagen con los colores y el logo del proyecto, y devuelve 3 opciones para que el usuario elija. Úsala cuando el usuario diga que sí a la imagen, o cuando pida "hazme la pieza para Instagram de este post".',
    inputSchema: z.object({
      red: z.enum(REDES as unknown as [string, ...string[]]),
      brief: z.string().min(4).describe('De qué va la pieza, con las palabras del usuario.'),
      formato: z
        .string()
        .optional()
        .describe('Pista del formato: "historia", "reel", "cuadrado", "carrusel", "miniatura".'),
      titular: z.string().optional().describe('El texto grande que va encima de la imagen.'),
      cta: z.string().optional().describe('El botón: "Agenda tu visita", "Pide informes".'),
    }),
    outputSchema: z.object({
      formato: z.string(),
      medidas: z.string(),
      opciones: z.array(z.object({ id: z.string(), angulo: z.string(), url: z.string() })),
      comoSeArmo: z.string(),
    }),
    execute: async (input) => {
      soloOperadores(ctx, 'hacer piezas');
      if (!esRed(input.red)) throw new Error('Esa red no está en el catálogo.');

      const prohibidas = palabrasProhibidasEn(
        ctx.kit,
        [input.brief, input.titular, input.cta].filter(Boolean).join(' '),
      );
      if (prohibidas.length) {
        throw new Error(
          `La marca de ${project.name} tiene prohibidas estas palabras: ${prohibidas.join(', ')}. Propón otras y lo volvemos a intentar.`,
        );
      }

      const resultado = await generarPiezas({
        project,
        kit: ctx.kit,
        red: input.red,
        formatoPista: input.formato ?? null,
        brief: input.brief,
        titular: input.titular ?? null,
        cta: input.cta ?? null,
      });
      const filas = await guardarLote({
        project,
        kit: ctx.kit,
        red: input.red,
        brief: input.brief,
        resultado,
      });

      return {
        formato: resultado.formato.label,
        medidas: `${resultado.formato.ancho} × ${resultado.formato.alto} px (${resultado.formato.ratio})`,
        opciones: filas.map((f) => ({
          id: f.id,
          angulo: String((f.metadata as any)?.angulo ?? 'opción'),
          url: f.url ?? '',
        })),
        comoSeArmo: resultado.notaCompositor,
      };
    },
  });

  const hacerPaqueteSocial = createTool({
    id: 'hacer-paquete-social',
    description:
      'Crea un paquete NATIVO para varias redes a partir de un brief: escribe copy, headline, CTA y alt text diferentes por red, elige sus medidas oficiales y genera 2 opciones de arte distintas por cada una. Úsala siempre que pidan una campaña o publicar el mismo tema en dos o más redes; no reutilices una sola pieza ni un solo copy.',
    inputSchema: z.object({
      redes: z.array(REDES_PUBLICABLES).min(1).max(6),
      brief: z.string().min(4),
      angulo: z.string().optional(),
      cta: z.string().optional(),
    }),
    outputSchema: z.object({
      packId: z.string(),
      redes: z.array(
        z.object({
          red: z.string(),
          copy: z.string(),
          headline: z.string(),
          cta: z.string(),
          formato: z.string(),
          medidas: z.string(),
          opciones: z.array(z.object({ id: z.string(), url: z.string(), angulo: z.string() })),
        }),
      ),
      fallos: z.array(z.object({ red: z.string(), motivo: z.string() })),
    }),
    execute: async (input) => {
      soloOperadores(ctx, 'hacer piezas');
      const prohibidas = palabrasProhibidasEn(
        ctx.kit,
        [input.brief, input.angulo, input.cta].filter(Boolean).join(' '),
      );
      if (prohibidas.length) {
        throw new Error(`La marca prohíbe estas palabras: ${prohibidas.join(', ')}.`);
      }
      const { generateSocialPack } = await import('../creative/social-pack');
      const pack = await generateSocialPack({
        project,
        kit: ctx.kit,
        redes: input.redes.filter((r) => r !== 'whatsapp') as never,
        brief: input.brief,
        angle: input.angulo,
        cta: input.cta,
        optionsPerNetwork: 2,
      });
      return {
        packId: pack.packId,
        redes: pack.networks.map((network) => ({
          red: network.red,
          copy: network.variant.copy,
          headline: network.variant.headline,
          cta: network.variant.cta,
          formato: network.formato.label,
          medidas: `${network.formato.ancho} × ${network.formato.alto} px`,
          opciones: network.piezas,
        })),
        fallos: pack.failures.map((failure) => ({ red: failure.red, motivo: failure.reason })),
      };
    },
  });

  const fotoDeProducto = createTool({
    id: 'foto-de-producto',
    description:
      'Hace una foto de producto, una toma con una persona usando el producto (UGC) o un video corto. Es otro motor, especializado en eso — úsalo cuando pidan "una foto de producto", "un video", "alguien usándolo" o "un anuncio con actor".',
    inputSchema: z.object({
      encargo: z.enum(['producto', 'ugc', 'anuncio', 'video']),
      red: z.enum(REDES as unknown as [string, ...string[]]),
      brief: z.string().min(4),
      formato: z.string().optional(),
    }),
    outputSchema: z.object({ url: z.string(), nota: z.string() }),
    execute: async (input) => {
      soloOperadores(ctx, 'hacer piezas');
      if (!esRed(input.red)) throw new Error('Esa red no está en el catálogo.');
      const r = await generarConHiggsfield({
        project,
        kit: ctx.kit,
        encargo: input.encargo,
        red: input.red,
        formatoPista: input.formato ?? null,
        brief: input.brief,
      });
      if ('error' in r) throw new Error(r.error);
      const fila = await guardarUna({
        project,
        kit: ctx.kit,
        red: input.red,
        formatoId: r.formato.id,
        brief: input.brief,
        pieza: r.pieza,
        motor: 'higgsfield',
      });
      return { url: fila.url ?? r.pieza.url, nota: r.pieza.nota ?? 'Lista.' };
    },
  });

  // ------------------------------------------------------------- publicar
  const publicarPost = createTool({
    id: 'publicar-post',
    description:
      'Publica de verdad en la red que el usuario aprobó, CON LA CUENTA DE ESTE PROYECTO. Úsala solo cuando el usuario ya dijo que sí al texto. Si hay una pieza aprobada para esa red, se adjunta sola.',
    inputSchema: z.object({
      red: REDES_PUBLICABLES,
      texto: z.string().min(1),
      tema: z.string().optional(),
      piezaId: z.string().optional().describe('Id de la pieza que el usuario eligió, si eligió una.'),
      cuando: z
        .string()
        .optional()
        .describe('Para programar: fecha y hora ISO con zona (ej. 2026-12-16T10:00:00-05:00). Sin esto sale ya.'),
      piezaIds: z.array(z.string()).optional().describe('Varias piezas en orden = carrusel.'),
      videoUrl: z.string().optional().describe('Liga de un video hecho con hacer-video.'),
      tipo: z.enum(['feed', 'historia', 'reel']).optional(),
      primerComentario: z.string().optional(),
      titulo: z.string().optional().describe('Título para YouTube/TikTok.'),
    }),
    /**
     * `publicado` y `externalUrl` son la REGLA DURA del issue #47.
     *
     * La QA midió al Asistente publicando de verdad
     * (`urn:li:share:7505967549709213696`, fila `9ec7abe3` en `posts`) y
     * contestándole al usuario que había fallado por contenido duplicado. Quien
     * lee esa respuesta vuelve a publicar y sale doble.
     *
     * Con estos dos campos el resultado de la tool ya no se puede interpretar:
     * `publicado:true` significa que hay un post allá afuera, y
     * `src/agent/project-agent.ts` reescribe la respuesta final si el modelo se
     * atreve a decir lo contrario.
     */
    outputSchema: z.object({
      publicado: z.boolean(),
      externalUrl: z.string().nullable(),
      url: z.string().nullable(),
      cuenta: z.string(),
      conImagen: z.boolean(),
    }),
    execute: async (input) => {
      soloOperadores(ctx, 'publicar');
      const toolkit = TOOLKIT_DE_RED[input.red];
      if (!toolkit) throw new Error(`Por ${input.red} todavía no se publica.`);

      // La pieza: la que eligió, o la última aprobada de esa red.
      const { getPieza } = await import('../creative/repo');
      const pieza = input.piezaId
        ? await getPieza(orgId, project.id, input.piezaId)
        : input.red === 'whatsapp'
          ? null
          : await piezaAprobadaDe(orgId, project.id, input.red as never);

      if (pieza && pieza.red !== input.red && input.red !== 'whatsapp') {
        throw new Error(`Esa pieza es de ${pieza.red}; no se puede publicar como ${input.red}.`);
      }

      // Carrusel: varias piezas en el orden que dijo el usuario.
      const extras: string[] = [];
      for (const id of input.piezaIds ?? []) {
        const p = await getPieza(orgId, project.id, id);
        if (p?.url) extras.push(p.url);
      }
      if (input.videoUrl && /^https:\/\//.test(input.videoUrl)) extras.push(input.videoUrl);
      if (input.red === 'instagram' && !pieza?.url && !extras.length) {
        throw new Error(
          'Instagram no deja publicar sin imagen. Hazle la pieza primero con hacer-pieza y que el usuario elija una.',
        );
      }

      const out = await publishForProject({
        orgId,
        project,
        platform: toolkit,
        text: input.texto,
        topic: input.tema ?? null,
        media: extras.length ? null : (pieza?.url ?? null),
        medias: extras.length ? extras : null,
        tipo: input.tipo ?? null,
        primerComentario: input.primerComentario ?? null,
        titulo: input.titulo ?? null,
        pieceId: pieza?.id ?? null,
        actor: ctx.quien,
        metadata: { origin: 'project-agent', programadoPara: input.cuando ?? null },
        cuando: input.cuando && !Number.isNaN(Date.parse(input.cuando)) ? new Date(input.cuando).toISOString() : null,
      });

      await remember({
        refType: 'post',
        refId: out.postId!,
        content: `${input.tema ?? project.name} | ${input.texto}`,
        metadata: { red: input.red, projectId: project.id, conImagen: Boolean(pieza?.url) },
      }).catch(() => undefined);

      return {
        // Si llegamos aquí, el servicio no lanzó y la fila ya está en `posts`:
        // el post EXISTE. Cualquier otra lectura de este turno es una mentira.
        publicado: true,
        externalUrl: out.url,
        url: out.url,
        cuenta: `la cuenta de ${RED_LABEL[input.red as never] ?? input.red} de ${project.name}`,
        conImagen: Boolean(pieza?.url) || extras.length > 0,
      };
    },
  });

  // ----------------------------------------------------------- saber cosas
  const medidasDeRed = createTool({
    id: 'medidas-de-red',
    description:
      'Contesta cuánto mide una pieza en una red: píxeles, proporción, peso máximo, duración, límites de texto y zona segura. SIEMPRE cita la fuente oficial y la fecha que devuelve. Úsala en cuanto pregunten "¿qué medidas lleva…?".',
    inputSchema: z.object({
      red: z.enum(REDES as unknown as [string, ...string[]]),
      formato: z
        .string()
        .optional()
        .describe('"reel", "historia", "carrusel", "miniatura", "cuadrado", "video"…'),
    }),
    outputSchema: z.object({
      respuesta: z.string(),
      fuente: z.string(),
      leidoEl: z.string(),
      otrosFormatos: z.array(z.string()),
    }),
    execute: async (input) => {
      if (!esRed(input.red)) throw new Error('Esa red no está en el catálogo.');
      const f = elegirFormato(input.red, input.formato ?? null);
      return {
        respuesta: specEnPalabras(f),
        fuente: f.fuente,
        leidoEl: f.leidoEl,
        otrosFormatos: formatosDe(input.red)
          .filter((o) => o.id !== f.id)
          .map((o) => o.label),
      };
    },
  });

  const buscarEnDiseno = createTool({
    id: 'buscar-en-diseno',
    description:
      'Busca en la memoria de diseño de Gossip: cómo se diseña para cada red, las REGLAS y políticas oficiales de cada red (qué te banea, cuántas publicaciones al día acepta la API) y las leyes mexicanas de publicidad y datos, cómo se usa Higgsfield, el protocolo de diseño de la casa y los manuales de marca. Úsala antes de opinar de diseño o de decir qué se puede publicar. Contesta SIEMPRE citando la URL oficial que devuelve.',
    inputSchema: z.object({
      pregunta: z.string().min(4),
      tema: z
        .enum(['higgsfield', 'diseno', 'marca', 'spec-red', 'playbook', 'brain', 'reglas'])
        .optional(),
    }),
    outputSchema: z.object({
      hallazgos: z.array(z.object({ titulo: z.string(), texto: z.string(), fuente: z.string() })),
    }),
    execute: async (input) => {
      const hits = await buscarDiseno(input.pregunta, { k: 4, category: input.tema });
      return {
        hallazgos: hits.map((h) => ({
          titulo: h.title ?? 'sin título',
          texto: h.content.slice(0, 1200),
          // `sourcePath` de una regla ES su URL oficial. Por eso la respuesta
          // puede citar la fuente sin que nadie tenga que buscarla.
          fuente: h.sourcePath,
        })),
      };
    },
  });

  const recordar = createTool({
    id: 'recordar',
    description:
      'Busca en lo que este proyecto ya sabe: publicaciones anteriores, su base de conocimiento y sus conversaciones. Úsala para no repetirte y para contestar con sus precios y sus reglas.',
    inputSchema: z.object({ pregunta: z.string().min(3), cuantos: z.number().int().min(1).max(10).optional() }),
    outputSchema: z.object({
      hallazgos: z.array(z.object({ tipo: z.string(), texto: z.string() })),
    }),
    execute: async (input) => {
      const hits = await recall(input.pregunta, { k: input.cuantos ?? 5 });
      return { hallazgos: hits.map((h) => ({ tipo: h.refType, texto: h.content })) };
    },
  });

  const guardarConocimiento = createTool({
    id: 'guardar-conocimiento',
    description:
      'Guarda algo que el usuario le enseñó a Gossip sobre ESTE proyecto: precios, formas de pago, preguntas frecuentes, cómo hablan con sus clientes.',
    inputSchema: z.object({
      contenido: z.string().min(20),
      titulo: z.string().optional(),
      fuente: z.string().optional(),
    }),
    outputSchema: z.object({ ok: z.boolean() }),
    execute: async (input) => {
      soloOperadores(ctx, 'guardar conocimiento');
      const { guardarFuente } = await import('../creative/cerebro');
      const id = await guardarFuente(project, {
        titulo: input.titulo ?? input.contenido.slice(0, 60),
        contenido: input.contenido,
        source: input.fuente ?? null,
      });
      return { ok: Boolean(id) };
    },
  });

  const consultarCerebro = createTool({
    id: 'consultar-cerebro',
    description:
      'Busca en el Cerebro de ESTE proyecto: sus páginas, PDFs, documentos, fotos y notas que el usuario le dio. Es la fuente de verdad: úsala ANTES de escribir textos, piezas o respuestas sobre la marca, sus productos, precios, ubicaciones o reglas. Si algo no está ahí, no lo inventes.',
    inputSchema: z.object({ pregunta: z.string().min(3), cuantos: z.number().int().min(1).max(10).optional() }),
    outputSchema: z.object({ hallazgos: z.array(z.object({ fuente: z.string().nullable(), texto: z.string() })) }),
    execute: async (input) => {
      const { consultarCerebro: buscar } = await import('../creative/cerebro');
      const r = await buscar(project, input.pregunta, input.cuantos ?? 6);
      return { hallazgos: r.map((h) => ({ fuente: h.titulo, texto: h.texto })) };
    },
  });


  // ---- Luis, 15-dic: el Estudio completo ----
  const laminaSchema = z.object({
    titular: z.string(),
    subtitulo: z.string().optional().nullable(),
    cta: z.string().optional().nullable(),
    escena: z.string().optional().nullable().describe('Qué se ve en la foto de esta lámina.'),
  });
  const estudioTool = createTool({
    id: 'estudio',
    description:
      'El Estudio: arma piezas de varios tipos en capas (foto limpia + texto editable). tipo: carrusel (3-10 láminas, portada→contenido→CTA), historia (9:16), anuncio (misma foto con 2-4 versiones de texto A/B), cartel (evento: titular, fecha y lugar en datos), ficha (producto o propiedad: precio y datos clave), presentacion (láminas 16:9 de presentación comercial + PDF). Escribe tú los textos de cada lámina/versión, cortos y con gancho, siguiendo el Cerebro y Mi negocio.',
    inputSchema: z.object({
      tipo: z.enum(['carrusel', 'historia', 'anuncio', 'cartel', 'ficha', 'presentacion']),
      red: z.string().optional().describe('instagram por defecto'),
      tema: z.string().min(3),
      laminas: z.array(laminaSchema).optional(),
      variantes: z.array(laminaSchema).optional(),
      titular: z.string().optional(),
      subtitulo: z.string().optional(),
      cta: z.string().optional(),
      datos: z.array(z.string()).optional(),
      plantilla: z
        .enum(['editorial', 'portada', 'dividido', 'tarjeta', 'dato', 'cita'])
        .optional()
        .describe('Diseño: editorial (foto completa), portada, dividido (foto + panel), tarjeta (ficha flotante), dato (número grande), cita (testimonio). Si no, se elige solo según la red.'),
    }),
    outputSchema: z.object({
      piezas: z.array(z.object({ id: z.string(), url: z.string().nullable(), angulo: z.string() })),
      pdf: z.string().nullable(),
      fallos: z.array(z.any()),
      donde: z.string(),
    }),
    execute: async (input) => {
      soloOperadores(ctx, 'hacer piezas');
      const { hacerEnEstudio, presentacionEnPdf } = await import('../creative/estudio');
      const { esRed } = await import('../creative/specs');
      const redPedida = (input.red ?? 'instagram').toLowerCase().replace(/^x$/, 'twitter');
      const r = await hacerEnEstudio({
        project,
        kit: ctx.kit ?? null,
        tipo: input.tipo,
        red: (esRed(redPedida) ? redPedida : 'instagram') as never,
        tema: input.tema,
        laminas: input.laminas as never,
        variantes: input.variantes as never,
        titular: input.titular ?? null,
        subtitulo: input.subtitulo ?? null,
        cta: input.cta ?? null,
        datos: input.datos,
        plantilla: input.plantilla ?? null,
      });
      let pdf: string | null = null;
      if (input.tipo === 'presentacion') {
        pdf = await presentacionEnPdf(
          r.piezas.map((p) => p.url!).filter(Boolean),
          `${project.name} · ${input.tema}`.slice(0, 80),
        ).catch(() => null);
      }
      return {
        piezas: r.piezas.map((p) => ({ id: p.id, url: p.url, angulo: String((p.metadata as { angulo?: string })?.angulo ?? '') })),
        pdf,
        fallos: r.fallos,
        donde: `/projects/${project.id}/contenido?vista=piezas`,
      };
    },
  });

  // ---- Luis, 15-dic: el flujo de publicación ----
  const armarPublicacionTool = createTool({
    id: 'armar-publicacion',
    description:
      'LA FORMA BUENA de hacer una publicación completa: consulta el Cerebro y la Suite, revisa la tendencia y los límites de la red, escribe gancho + copy + hashtags + CTA, arma la pieza en el Estudio y la revisa con la vista antes de entregarla. formato: post, carrusel, historia, anuncio (A/B), cartel o ficha. Termina en PROPUESTA (no publica). Úsala cuando pidan "hazme una publicación/post/campaña".',
    inputSchema: z.object({
      red: z.string().optional(),
      tema: z.string().min(3),
      formato: z.enum(['post', 'carrusel', 'historia', 'anuncio', 'cartel', 'ficha']).optional(),
      objetivo: z.string().optional(),
    }),
    outputSchema: z.object({ propuesta: z.any() }),
    execute: async (input) => {
      soloOperadores(ctx, 'armar publicaciones');
      const { armarPublicacion } = await import('./flujo-publicacion');
      const r = await armarPublicacion({
        project,
        kit: ctx.kit ?? null,
        red: (input.red ?? 'instagram').toLowerCase(),
        tema: input.tema,
        formato: input.formato ?? 'post',
        objetivo: input.objetivo,
      });
      return { propuesta: { ...r, donde: `/projects/${project.id}/contenido?vista=piezas` } };
    },
  });

  // ---- Luis, 15-dic: video y voz ----
  const hacerVideoTool = createTool({
    id: 'hacer-video',
    description:
      'Hace un video con Grok (2-15 s): reel/historia vertical o horizontal. Puede ANIMAR una pieza (piezaId) o crearlo desde la descripción. Cuesta dinero: llámala primero SIN confirmado para cotizar, dile al usuario el precio y vuelve a llamarla con confirmado=true solo si dijo que sí.',
    inputSchema: z.object({
      descripcion: z.string().min(5).describe('Qué pasa en el video: escena, movimiento de cámara, ambiente.'),
      segundos: z.union([z.number(), z.string()]).optional(),
      vertical: z.union([z.boolean(), z.string()]).optional(),
      piezaId: z.string().optional(),
      calidad: z.enum(['normal', 'alta']).optional(),
      red: z.string().optional(),
      confirmado: z.union([z.boolean(), z.string()]).optional(),
    }),
    outputSchema: z.object({ estado: z.string(), url: z.string().nullable(), id: z.string().nullable(), usd: z.number(), nota: z.string() }),
    execute: async (input) => {
      soloOperadores(ctx, 'hacer videos');
      const m = await import('../creative/video-audio');
      const seg = Math.max(2, Math.min(15, Number(input.segundos) || 8));
      const c = m.cotizarVideo(seg, input.calidad);
      const si = input.confirmado === true || String(input.confirmado).toLowerCase() === 'true';
      if (!si) {
        const gastado = await m.gastoDelMes(project);
        return {
          estado: 'cotizacion', url: null, id: null, usd: c.usd,
          nota: `Un video de ${seg} s cuesta ~${c.usd} USD (${c.modelo}, ${c.resolucion}). Este mes van ${gastado.toFixed(2)} de ${m.topeMensualUsd()} USD. Pregunta al usuario si lo hago.`,
        };
      }
      let imagenUrl: string | null = null;
      if (input.piezaId) {
        const { getPieza } = await import('../creative/repo');
        imagenUrl = (await getPieza(orgId, project.id, input.piezaId))?.url ?? null;
      }
      const vertical = input.vertical === undefined ? true : input.vertical === true || String(input.vertical) === 'true';
      const r = await m.hacerVideo({
        project, kit: ctx.kit ?? null, red: (input.red ?? 'instagram').toLowerCase(), prompt: input.descripcion,
        segundos: seg, vertical, imagenUrl, calidad: input.calidad,
      });
      return {
        estado: r.estado, url: r.url ?? null, id: r.id, usd: r.usd,
        nota: r.estado === 'lista' ? 'Listo; también quedó en Estudio > Piezas.' : r.estado === 'pendiente' ? 'Sigue cocinándose; revísalo en un minuto con revisar-video.' : `No salió: ${(r as { motivo?: string }).motivo ?? ''}`,
      };
    },
  });

  const revisarVideoTool = createTool({
    id: 'revisar-video',
    description: 'Revisa si un video que quedó pendiente ya está listo (por su id de pieza).',
    inputSchema: z.object({ piezaId: z.string() }),
    outputSchema: z.object({ estado: z.string(), url: z.string().nullable() }),
    execute: async (input) => {
      const { getPieza } = await import('../creative/repo');
      const p = await getPieza(orgId, project.id, input.piezaId);
      const req = (p?.metadata as { requestId?: string })?.requestId;
      if (!p || !req) throw new Error('No encontré ese video.');
      if (p.url) return { estado: 'lista', url: p.url };
      const { revisarVideo } = await import('../creative/video-audio');
      const r = await revisarVideo(p.id, req);
      return { estado: r.estado, url: r.url ?? null };
    },
  });

  const hacerAudio = createTool({
    id: 'hacer-audio',
    description:
      'Convierte un guion en audio narrado (MP3) con voz de Grok: episodios cortos tipo PITCH8, locución de anuncio, audio para reel o presentación. Escribe tú el guion natural para escucharse. Voces: eve, ara, aurora, carina, celeste (mujer); altair, atlas, castor, cosmo (hombre). Cuesta centavos.',
    inputSchema: z.object({
      guion: z.string().min(5),
      voz: z.string().optional(),
      titulo: z.string().optional(),
      idioma: z.string().optional().describe('es-MX por defecto'),
    }),
    outputSchema: z.object({ url: z.string(), id: z.string(), usd: z.number() }),
    execute: async (input) => {
      soloOperadores(ctx, 'hacer audios');
      const { hacerVoz } = await import('../creative/video-audio');
      return hacerVoz({ project, kit: ctx.kit ?? null, texto: input.guion, voz: input.voz, idioma: input.idioma, titulo: input.titulo });
    },
  });

  const hacerReel = createTool({
    id: 'hacer-reel',
    description:
      'Reel vertical 9:16 con TEXTO ANIMADO (titular que entra palabra por palabra, subtítulo, lista que aparece renglón por renglón y botón al final), con el logo y el color de la marca. Lo renderiza el taller de la casa: NO cuesta (solo la foto base si no hay una). Úsalo para reels/historias en movimiento con mensaje; hacer-video es para video real generado. Puedes usar como fondo una pieza ya hecha (su url) y como audio un MP3 de hacer-audio. Titular máx 8 palabras.',
    inputSchema: z.object({
      tema: z.string().min(3),
      titular: z.string().min(2),
      subtitulo: z.string().optional(),
      lista: z.array(z.string()).max(5).optional().describe('2 a 5 puntos cortos (precio, m², beneficio)'),
      cta: z.string().optional(),
      etiqueta: z.string().optional().describe('ej. PREVENTA, NUEVO'),
      estilo: z.enum(['impacto', 'editorial', 'lista']).optional(),
      segundos: z.union([z.number(), z.string()]).optional(),
      red: z.string().optional(),
      fondoUrl: z.string().optional().describe('url de una foto o video ya hecho'),
      esVideo: z.boolean().optional(),
      audioUrl: z.string().optional().describe('url del MP3 de hacer-audio'),
      escena: z.string().optional().describe('qué se ve, si hay que generar la foto'),
    }),
    outputSchema: z.object({ id: z.string(), url: z.string(), segundos: z.number() }),
    execute: async (input) => {
      soloOperadores(ctx, 'hacer reels');
      const { hacerReel: hacer } = await import('../creative/reels');
      return hacer({
        project,
        kit: ctx.kit ?? null,
        red: input.red ?? 'instagram',
        tema: input.tema,
        titular: input.titular,
        subtitulo: input.subtitulo ?? null,
        lista: input.lista ?? null,
        cta: input.cta ?? null,
        etiqueta: input.etiqueta ?? null,
        estilo: input.estilo,
        segundos: input.segundos ? Number(input.segundos) : undefined,
        fondoUrl: input.fondoUrl ?? null,
        esVideo: input.esVideo,
        audioUrl: input.audioUrl ?? null,
        escena: input.escena ?? null,
      });
    },
  });

  // ---- Luis, 15-dic: la Suite ----
  const consultarSuite = createTool({
    id: 'consultar-suite',
    description:
      'Busca en la V Business Suite (la memoria de toda la casa: manuales de publicación, investigación de TikTok, reglas de diseño, marcas de Luis, lo que ya se hizo y aprendió en campañas). Úsala para saber CÓMO se hace algo bien en la casa o qué se decidió antes.',
    inputSchema: z.object({ pregunta: z.string().min(3), cuantos: z.union([z.number(), z.string()]).optional() }),
    outputSchema: z.object({ hallazgos: z.array(z.any()) }),
    execute: async (input) => {
      const { llamarSuite } = await import('../suite/cliente');
      const { consultarCasa } = await import('../creative/cerebro');
      const n = Math.min(Number(input.cuantos) || 6, 12);
      // La Suite en vivo + la copia local de la casa (si la Suite no contesta, queda la copia).
      const [r, local] = await Promise.all([
        llamarSuite('conocimiento_buscar', { pregunta: input.pregunta, n }).catch(() => null) as Promise<any>,
        consultarCasa(input.pregunta, 4).catch(() => []),
      ]);
      return {
        hallazgos: [
          ...((r?.piezas ?? []) as any[]).map((p: any) => ({
            titulo: p.titulo,
            verdad: p.verdad,
            fecha: p.fecha,
            texto: String(p.contenido ?? '').slice(0, 1200),
          })),
          ...local.map((l) => ({ titulo: `Copia de la casa: ${l.titulo ?? ''}`, verdad: 'comprobado', fecha: null, texto: l.texto.slice(0, 1200) })),
        ],
      };
    },
  });

  const estiloDeMarcaFamosa = createTool({
    id: 'estilo-de-referencia',
    description:
      'Trae el sistema de diseño de una marca famosa (Apple, Nike, Airbnb, Stripe, Ferrari… 80+) para tomar su ESTILO como referencia (tipografía, color, composición). Nunca copiar logo ni nombre.',
    inputSchema: z.object({ marca: z.string().optional(), buscar: z.string().optional() }),
    outputSchema: z.object({ referencia: z.any() }),
    execute: async (input) => {
      const { llamarSuite } = await import('../suite/cliente');
      const r = input.marca
        ? await llamarSuite('diseno', { accion: 'marca', marca: input.marca.toLowerCase() })
        : await llamarSuite('diseno', { accion: 'marcas', buscar: input.buscar ?? '' });
      const t = typeof r === 'string' ? r : JSON.stringify(r);
      return { referencia: t.slice(0, 6000) };
    },
  });

  // ---- Luis, 15-dic: ojos y manos completos ----
  const queSePuede = createTool({
    id: 'que-se-puede-en',
    description:
      'Hasta dónde podemos actuar en cada red por la API: si acepta texto solo, foto, carrusel, historia, video, primer comentario, programar, sus límites y lo que NO se puede. Úsala antes de prometer un formato.',
    inputSchema: z.object({ red: z.string().optional() }),
    outputSchema: z.object({ capacidades: z.any() }),
    execute: async (input) => {
      const { CAPACIDADES } = await import('../creative/capacidades-redes');
      const r = input.red?.toLowerCase().replace('twitter', 'x');
      return { capacidades: r && CAPACIDADES[r] ? CAPACIDADES[r] : CAPACIDADES };
    },
  });

  const verTodo = createTool({
    id: 'ver-todo',
    description:
      'Mira TODO el proyecto de un jalón: redes conectadas (con qué cuenta), WhatsApp, Mi negocio (logo, colores, tono), las fuentes del Cerebro, las piezas con su id y estado, lo último publicado y los leads. Úsala antes de decir que algo falta o no existe, y cuando necesites el id de una pieza.',
    inputSchema: z.object({}),
    outputSchema: z.object({ vista: z.any() }),
    execute: async () => {
      const { vistaDelProyecto } = await import('./vista');
      const kit = await import('../creative/brand-kit').then((m) => m.getBrandKit(orgId, project.id)).catch(() => null);
      return { vista: await vistaDelProyecto(orgId, project, kit, true) };
    },
  });

  const listarPiezasTool = createTool({
    id: 'listar-piezas',
    description:
      'Lista las piezas del proyecto con su id, red, estado (propuesta, aprobada, programada, publicada…), titular e imagen. Filtra por red o estado. Úsala para saber cuál es "la segunda", "la de Tulum", etc.',
    inputSchema: z.object({
      red: z.string().optional(),
      estado: z.string().optional(),
      cuantas: z.union([z.number(), z.string()]).optional(),
    }),
    outputSchema: z.object({ piezas: z.array(z.any()) }),
    execute: async (input) => {
      const { listarPiezas } = await import('../creative/repo');
      const filas = await listarPiezas(orgId, project.id, {
        red: input.red as never,
        estado: input.estado as never,
        limite: Math.min(Number(input.cuantas) || 20, 60),
      });
      return {
        piezas: filas.map((p, i) => ({
          n: i + 1,
          id: p.id,
          red: p.red,
          estado: p.estado,
          titular: String((p.metadata as { capas?: { titular?: string } })?.capas?.titular ?? p.brief ?? '').slice(0, 100),
          url: p.url,
          creada: p.createdAt.toISOString().slice(0, 16),
        })),
      };
    },
  });

  const verImagen = createTool({
    id: 'ver-imagen',
    description:
      'Mira una imagen con tus propios ojos: una pieza (por su id) o cualquier imagen por su liga (un post de la competencia, una foto del cliente). Dile qué buscar: si el texto se lee, si respeta la marca, qué tiene, qué mejorar.',
    inputSchema: z.object({
      piezaId: z.string().optional(),
      url: z.string().optional(),
      queBuscar: z.string().optional(),
    }),
    outputSchema: z.object({ lo_que_veo: z.string() }),
    execute: async (input) => {
      let url = input.url ?? null;
      if (input.piezaId) {
        const { getPieza } = await import('../creative/repo');
        const p = await getPieza(orgId, project.id, input.piezaId);
        if (!p?.url) throw new Error('No encontré esa pieza o no tiene imagen.');
        url = p.url;
      }
      if (!url || !/^https?:\/\//.test(url)) throw new Error('Dame el id de una pieza o la liga de una imagen.');
      const r = await fetch(url);
      if (!r.ok) throw new Error(`No pude bajar la imagen (${r.status}).`);
      const bytes = Buffer.from(await r.arrayBuffer());
      const { verConGrok } = await import('../../lib/grok-vision');
      const texto = await verConGrok({
        imagenes: [{ bytes, mime: r.headers.get('content-type') || 'image/jpeg' }],
        instruccion: `Eres el director de arte de Gossip. Mira esta imagen y contesta en español, claro y corto. ${
          input.queBuscar ? `Lo que te piden revisar: ${input.queBuscar}.` : 'Describe qué se ve, transcribe el texto y di qué mejorarías.'
        }`,
      });
      return { lo_que_veo: texto };
    },
  });

  const editarMiNegocio = createTool({
    id: 'editar-mi-negocio',
    description:
      'Cambia Mi negocio (el kit de marca de este proyecto): tono de voz, colores (hex), logo (liga de imagen) y palabras prohibidas. Lo que no mandes no se toca. Úsala cuando el usuario diga "mi color es…", "usa este logo", "no digas…", "habla más…".',
    inputSchema: z.object({
      tono: z.string().optional(),
      colores: z.array(z.string()).optional().describe('Hex en orden: primario, secundario, acento, texto.'),
      logoUrl: z.string().optional(),
      palabrasProhibidas: z.array(z.string()).optional(),
    }),
    outputSchema: z.object({ ok: z.boolean(), cambiado: z.array(z.string()) }),
    execute: async (input) => {
      soloOperadores(ctx, 'cambiar Mi negocio');
      const { saveBrandKit, esHex } = await import('../creative/brand-kit');
      const cambio: Record<string, unknown> = {};
      const cambiado: string[] = [];
      if (input.tono) { cambio.tono = input.tono; cambiado.push('tono'); }
      if (input.colores?.length) {
        const roles = ['primario', 'secundario', 'acento', 'texto'] as const;
        const hex = input.colores.map((c) => (c.startsWith('#') ? c : `#${c}`).toUpperCase()).filter((c) => esHex(c));
        if (hex.length) { cambio.paleta = hex.slice(0, 6).map((h, i) => ({ rol: roles[i] ?? 'acento', hex: h })); cambiado.push('colores'); }
      }
      if (input.logoUrl && /^https?:\/\//.test(input.logoUrl)) { cambio.logoUrl = input.logoUrl; cambiado.push('logo'); }
      if (input.palabrasProhibidas) { cambio.palabrasProhibidas = input.palabrasProhibidas; cambiado.push('palabras prohibidas'); }
      if (!cambiado.length) throw new Error('No me dijiste qué cambiar.');
      await saveBrandKit(orgId, project.id, cambio as never, ctx.quien ?? null);
      return { ok: true, cambiado };
    },
  });

  const aprobarPiezaTool = createTool({
    id: 'aprobar-pieza',
    description: 'Aprueba una pieza (por su id) para que sea la que se publica en su red. Las hermanas de su lote se descartan.',
    inputSchema: z.object({ piezaId: z.string() }),
    outputSchema: z.object({ ok: z.boolean(), red: z.string().nullable() }),
    execute: async (input) => {
      soloOperadores(ctx, 'aprobar piezas');
      const { aprobarPieza } = await import('../creative/repo');
      const p = await aprobarPieza(orgId, project.id, input.piezaId, ctx.quien ?? null);
      if (!p) throw new Error('No encontré esa pieza.');
      return { ok: true, red: p.red };
    },
  });

  const olvidarFuente = createTool({
    id: 'olvidar-fuente',
    description: 'Quita una fuente del Cerebro de este proyecto (por su título o parte de él). Úsala cuando digan "olvida…", "eso ya no aplica".',
    inputSchema: z.object({ titulo: z.string().min(2) }),
    outputSchema: z.object({ quitadas: z.array(z.string()) }),
    execute: async (input) => {
      soloOperadores(ctx, 'quitar fuentes del Cerebro');
      const { fuentesDelProyecto, borrarFuente } = await import('../creative/cerebro');
      const q = input.titulo.toLowerCase();
      const filas = (await fuentesDelProyecto(project)).filter((f) =>
        `${f.title ?? ''} ${f.source ?? ''}`.toLowerCase().includes(q),
      );
      if (!filas.length) throw new Error('No encontré esa fuente en el Cerebro.');
      if (filas.length > 3) throw new Error(`Hay ${filas.length} fuentes que coinciden; dime cuál exactamente.`);
      for (const f of filas) await borrarFuente(project, f.id);
      return { quitadas: filas.map((f) => f.title ?? f.source ?? 'fuente') };
    },
  });

  const postsRecientes = createTool({
    id: 'posts-recientes',
    description: 'Lo último que se publicó EN ESTE PROYECTO. Úsalo antes de escribir para no repetir.',
    inputSchema: z.object({ cuantos: z.number().int().min(1).max(20).optional() }),
    outputSchema: z.object({
      posts: z.array(z.object({ red: z.string(), texto: z.string(), cuando: z.string().nullable() })),
    }),
    execute: async (input) => {
      const filas = await db
        .select()
        .from(posts)
        .where(and(eq(posts.orgId, orgId), eq(posts.projectId, project.id)))
        .orderBy(desc(posts.createdAt))
        .limit(input.cuantos ?? 8);
      return {
        posts: filas.map((r) => ({
          red: r.platform,
          texto: r.text,
          cuando: r.publishedAt?.toISOString() ?? null,
        })),
      };
    },
  });

  const estadoDelProyecto = createTool({
    id: 'estado-del-proyecto',
    description:
      'Cómo está este proyecto ahora: qué canales tiene conectados, si ya cargó su marca, cuántos leads trae sin contactar y cómo va la pauta de Meta (gasto y costo por lead). Úsalo cuando pregunten "¿cómo vamos?", "¿cuánto llevo gastado?" o antes de prometer algo que necesite una conexión.',
    inputSchema: z.object({}),
    outputSchema: z.object({ resumen: z.string() }),
    execute: async () => {
      const { pendientesDelProyecto } = await import('../assistant/guia');
      const g = await pendientesDelProyecto({ orgId, project, kit: ctx.kit });

      // Corrida 11. El gasto de la pauta es la pregunta que Luis hace cada
      // mañana, y hasta hoy el Asistente no la podía contestar: leía canales y
      // leads, nunca dinero. Va aquí y no en una herramienta aparte porque
      // "¿cómo vamos?" y "¿cuánto llevo gastado?" son la misma pregunta.
      //
      // Si Meta Ads no está conectado o Facebook no contesta, esto NO rompe el
      // resumen: se calla esa línea y las demás salen igual.
      let pauta = '';
      try {
        const { resumenAnunciosMeta, resumenEnUnaLinea } = await import('../channels/metaads');
        const r = await resumenAnunciosMeta(project);
        if (r.conectado) pauta = resumenEnUnaLinea(r);
      } catch {
        pauta = '';
      }

      return {
        resumen: [
          `Canales conectados: ${g.conectados.length ? g.conectados.join(', ') : 'ninguno todavía'}.`,
          g.kitCompleto ? 'La marca ya está cargada.' : 'Todavía no hay kit de marca.',
          `Leads sin contactar: ${g.leadsSinContactar}.`,
          pauta,
          g.sugerencias.length
            ? `Lo que yo haría ahora: ${g.sugerencias.map((s) => s.texto).join(' · ')}`
            : 'No hay nada urgente.',
        ]
          .filter(Boolean)
          .join(' '),
      };
    },
  });

  // ----------------------------------------------------------- operación
  const mandarWhatsapp = createTool({
    id: 'mandar-whatsapp',
    description:
      'Manda un WhatsApp desde el número de ESTE proyecto. Solo con un número que el usuario haya dicho y después de que apruebe el texto.',
    inputSchema: z.object({
      a: z.string().min(8).describe('Teléfono en dígitos, sin +.'),
      mensaje: z.string().min(1),
    }),
    outputSchema: z.object({ ok: z.boolean() }),
    execute: async (input) => {
      soloOperadores(ctx, 'mandar mensajes');
      // La compuerta dura del issue #40: WhatsApp no sale hasta que Luis lo
      // abra, y el Asistente es justo el camino por el que se colaría sin que
      // nadie apretara un botón.
      if (!whatsappHabilitado()) throw new Error(WHATSAPP_APAGADO);
      const enviado = await sendViaBridge(input.a, input.mensaje);
      const fila = await insertMessage({
        externalId: enviado.id ?? null,
        fromNumber: input.a,
        toNumber: input.a,
        body: input.mensaje,
        direction: 'outbound',
        respondedBy: 'agente',
        messageTimestamp: new Date(),
      });
      await remember({
        refType: 'whatsapp',
        refId: fila.id,
        content: input.mensaje,
        metadata: { a: input.a, projectId: project.id, quien: ctx.quien },
      }).catch(() => undefined);
      return { ok: true };
    },
  });

  const leerUrl = createTool({
    id: 'leer-url',
    description: 'Lee una página web y devuelve su texto limpio. Para revisar la competencia o una página que el usuario pegó.',
    inputSchema: z.object({ url: z.string().url(), maxChars: z.number().int().max(40000).optional() }),
    outputSchema: z.object({ titulo: z.string().nullable(), contenido: z.string() }),
    execute: async (input) => {
      const r = await readUrl(input.url, { maxChars: input.maxChars });
      return { titulo: r.title, contenido: r.content };
    },
  });

  const buscarEnWeb = createTool({
    id: 'buscar-en-web',
    description: 'Busca en internet. Para datos frescos que Gossip no puede saber de memoria.',
    inputSchema: z.object({ consulta: z.string().min(3) }),
    outputSchema: z.object({
      resultados: z.array(z.object({ titulo: z.string(), url: z.string(), resumen: z.string() })),
    }),
    execute: async (input) => {
      const r = await search(input.consulta);
      return {
        resultados: (r.results ?? []).slice(0, 5).map((x) => ({
          titulo: x.title ?? '',
          url: x.url ?? '',
          resumen: (x.snippet ?? x.content ?? '').slice(0, 400),
        })),
      };
    },
  });

  // ------------------------------------------------------------- correo
  /**
   * Gmail existía por Composio desde la corrida 5 y **la app no lo usaba**: la
   * QA mandó un correo real por abajo (`1a0aa34f567ccf84`) mientras Gossip
   * contestaba `{"configured":false}`. Esta es la mitad que faltaba del lado
   * del Asistente.
   */
  const mandarCorreo = createTool({
    id: 'mandar-correo',
    description:
      'Manda un correo DESDE la cuenta de Gmail de este proyecto: seguimiento a un lead, confirmar una cita, mandar la información que pidieron. Úsala cuando el usuario diga "mándale un correo", "escríbele", "hazle seguimiento por mail". El texto se lo enseñas antes si el usuario no dijo que lo mandes ya.',
    inputSchema: z.object({
      a: z.string().email().describe('El correo de destino.'),
      asunto: z.string().min(3).max(140),
      mensaje: z.string().min(10),
    }),
    outputSchema: z.object({
      enviado: z.boolean(),
      a: z.string(),
      cuenta: z.string(),
    }),
    execute: async (input) => {
      soloOperadores(ctx, 'mandar correos');
      const { gmail } = await import('../channels/operacion');
      await gmail.sendEmail!(project, {
        to: input.a,
        subject: input.asunto,
        body: input.mensaje,
      });
      return {
        // Igual que `publicar-post`: si no lanzó, salió. No se narra otra cosa.
        enviado: true,
        a: input.a,
        cuenta: `el Gmail de ${project.name}`,
      };
    },
  });

  // ------------------------------------------------------------ YouTube
  const videosDelCanal = createTool({
    id: 'videos-del-canal',
    description:
      'Los videos del canal de YouTube de este proyecto, con sus vistas, likes y comentarios. Úsala cuando pregunten "¿cómo van mis videos?", "qué he subido a YouTube" o "cuál video jaló más".',
    inputSchema: z.object({ cuantos: z.number().int().min(1).max(25).optional() }),
    outputSchema: z.object({
      canal: z.string().nullable(),
      videos: z.array(
        z.object({
          titulo: z.string(),
          url: z.string(),
          vistas: z.number().nullable(),
          likes: z.number().nullable(),
          publicado: z.string().nullable(),
        }),
      ),
    }),
    execute: async (input) => {
      const { videosDeYoutube } = await import('../channels/publicacion');
      const r = await videosDeYoutube(project, input.cuantos ?? 10);
      return {
        canal: r.canal?.nombre ?? null,
        videos: r.videos.map((v) => ({
          titulo: v.titulo,
          url: v.url,
          vistas: v.vistas,
          likes: v.likes,
          publicado: v.publicado,
        })),
      };
    },
  });

  // ---------------------------------------------------- bandeja social
  const conversacionesPendientes = createTool({
    id: 'conversaciones-pendientes',
    description:
      'Los hilos de Messenger, DMs de Instagram y WhatsApp de este proyecto: quién escribió, qué dijo y cuáles están sin leer. Úsala cuando pregunten "¿quién me escribió?", "¿tengo mensajes?", "qué hay en el Instagram".',
    inputSchema: z.object({ soloSinLeer: z.boolean().optional() }),
    outputSchema: z.object({
      hilos: z.array(
        z.object({
          id: z.string(),
          canal: z.string(),
          quien: z.string(),
          ultimoTexto: z.string().nullable(),
          sinLeer: z.number(),
          tePuedeContestar: z.boolean(),
        }),
      ),
    }),
    execute: async (input) => {
      const { hilosDelProyecto } = await import('../projects/bandeja-social');
      const todos = await hilosDelProyecto(orgId, project.id, 40);
      const hilos = input.soloSinLeer ? todos.filter((h) => h.sinLeer > 0) : todos;
      return {
        hilos: hilos.map((h) => ({
          id: h.id,
          canal: h.canal,
          quien: h.quien,
          ultimoTexto: h.ultimoTexto,
          sinLeer: h.sinLeer,
          tePuedeContestar: h.respondible,
        })),
      };
    },
  });

  const contestarConversacion = createTool({
    id: 'contestar-conversacion',
    description:
      'Contesta un hilo de Messenger o de un DM de Instagram, con la cuenta de este proyecto. Úsala solo cuando el usuario ya aprobó el texto. El id del hilo sale de conversaciones-pendientes.',
    inputSchema: z.object({
      hiloId: z.string().min(8),
      mensaje: z.string().min(1),
    }),
    outputSchema: z.object({ enviado: z.boolean(), canal: z.string() }),
    execute: async (input) => {
      soloOperadores(ctx, 'contestar mensajes');
      const { hilosDelProyecto, responderEnHilo } = await import('../projects/bandeja-social');
      const hilo = (await hilosDelProyecto(orgId, project.id, 200)).find(
        (h) => h.id === input.hiloId,
      );
      if (!hilo) throw new Error('Ese hilo no es de este proyecto.');

      const r = await responderEnHilo({
        project,
        conversacionId: input.hiloId,
        texto: input.mensaje,
        // Quién contestó queda en el mensaje guardado. Sin nombre, "Gossip":
        // el hilo tiene que decir quién habló, aunque haya sido el agente.
        quien: ctx.quien ?? 'Gossip',
      });
      if (!r.ok) throw new Error(r.motivo ?? 'No se pudo mandar.');
      return { enviado: true, canal: String(hilo.canal) };
    },
  });

  // -------------------------------------------------------- prospección
  const buscarNegocios = createTool({
    id: 'buscar-negocios',
    description:
      'Busca NEGOCIOS reales por giro y zona en Google Maps y los deja en la lista de Prospección del proyecto: nombre, dirección, teléfono, sitio y rating. Úsala cuando pidan "encuéntrame restaurantes en Tulum", "quiénes hay de este giro en tal colonia", "sácame prospectos". Solo negocios: nunca busques personas.',
    inputSchema: z.object({
      consulta: z
        .string()
        .min(4)
        .describe('El giro y la zona con las palabras del usuario: "restaurantes en Tulum".'),
      cuantos: z.number().int().min(1).max(20).optional(),
    }),
    outputSchema: z.object({
      encontrados: z.number(),
      nuevos: z.number(),
      via: z.string(),
      busquedasDelMes: z.number(),
      tope: z.number(),
      negocios: z.array(
        z.object({
          nombre: z.string(),
          telefono: z.string().nullable(),
          sitio: z.string().nullable(),
          rating: z.string().nullable(),
          direccion: z.string().nullable(),
        }),
      ),
    }),
    execute: async (input) => {
      soloOperadores(ctx, 'prospectar');
      const { buscarNegocios: buscar } = await import('../prospeccion/maps');
      const r = await buscar({
        project,
        consulta: input.consulta,
        limite: input.cuantos ?? 20,
        quien: ctx.quien,
      });
      return {
        encontrados: r.encontrados,
        nuevos: r.nuevos,
        via: r.via === 'composio' ? 'la cuenta de Google del proyecto' : 'la cuenta de Gossip',
        busquedasDelMes: r.costo.mes,
        tope: r.costo.tope,
        negocios: r.prospectos.slice(0, 20).map((p) => ({
          nombre: p.name,
          telefono: p.phone,
          sitio: p.website,
          rating: p.rating,
          direccion: p.address,
        })),
      };
    },
  });

  // -------------------------------------------------------- competencia
  const leerCompetencia = createTool({
    id: 'leer-competencia',
    description:
      'Contesta "¿qué hace la competencia?" con lo ÚLTIMO que se leyó de los rivales de este proyecto y de sus propias redes: cada cuánto publican, qué formatos usan y de dónde salió cada número. Si no hay rivales dados de alta, dilo y manda a la sección Competencia del proyecto.',
    inputSchema: z.object({ releer: z.boolean().optional().describe('Volver a leer ahora mismo.') }),
    outputSchema: z.object({
      veredicto: z.array(z.string()),
      filas: z.array(
        z.object({
          quien: z.string(),
          red: z.string(),
          porSemana: z.number().nullable(),
          fuente: z.string(),
          motivo: z.string().nullable(),
        }),
      ),
    }),
    execute: async (input) => {
      const { comparativo, leerPropio, leerRival, listarRivales } = await import(
        '../competencia/lectura'
      );
      if (input.releer && ctx.puedeOperar) {
        await leerPropio(project).catch(() => undefined);
        for (const rival of await listarRivales(orgId, project.id)) {
          await leerRival(project, rival).catch(() => undefined);
        }
      }
      const c = await comparativo(orgId, project.id);
      return {
        veredicto: c.veredicto,
        filas: c.filas.map((f) => ({
          quien: f.quien,
          red: f.red,
          porSemana: f.porSemana,
          fuente: f.fuente,
          motivo: f.motivo,
        })),
      };
    },
  });

  // ------------------------------------------------- borrar pieza
  const borrarPiezaTool = createTool({
    id: 'borrar-pieza',
    description:
      'Borra piezas del Estudio cuando el usuario lo pide. "Borra todo" o "borra todas" = todas:true. "Borra las de TikTok" = todas:true y red:"tiktok". Para una sola, piezaIds.',
    // Esquema tolerante: algunos modelos mandan "true" como texto o un solo id
    // suelto. Se acepta y se normaliza aquí en vez de fallar la llamada.
    inputSchema: z.object({
      piezaIds: z.union([z.array(z.string()), z.string()]).optional(),
      todas: z.union([z.boolean(), z.string()]).optional(),
      red: z.string().optional().describe('Solo las de esta red (con todas:true).'),
    }),
    outputSchema: z.object({ borradas: z.number() }),
    execute: async (input) => {
      soloOperadores(ctx, 'borrar piezas');
      const { borrarPieza, idsDePiezas } = await import('../creative/capas');
      const todas = input.todas === true || String(input.todas).toLowerCase() === 'true';
      const sueltos = Array.isArray(input.piezaIds)
        ? input.piezaIds
        : typeof input.piezaIds === 'string'
          ? input.piezaIds.split(/[\s,]+/).filter(Boolean)
          : [];
      const red = input.red && !/^(todas?|all)$/i.test(input.red) ? input.red : null;
      const ids = todas || (sueltos.length === 0 && red)
        ? await idsDePiezas({ orgId, projectId: project.id, red })
        : sueltos;
      let n = 0;
      for (const id of ids) {
        if (await borrarPieza({ orgId, projectId: project.id, pieceId: id }).catch(() => false)) n++;
      }
      return { borradas: n };
    },
  });

  // ------------------------------------------------- ojos: leer sus sitios
  const leerSitios = createTool({
    id: 'leer-sitios',
    description:
      'Lee las páginas web de la marca (las ligas o dominios que pase el usuario) y aprende de ellas: qué vende, cómo habla, fotos, logo y colores. Lo guarda en el Cerebro del proyecto y completa el kit de marca si le faltaba logo o colores. Úsala en cuanto el usuario pegue ligas o dominios.',
    inputSchema: z.object({ urls: z.array(z.string()).min(1).max(6) }),
    outputSchema: z.object({
      leidos: z.array(z.object({ url: z.string(), titulo: z.string().nullable() })),
      errores: z.array(z.string()),
      kit: z.array(z.string()),
    }),
    execute: async (input) => {
      soloOperadores(ctx, 'leer sitios');
      const { aprenderDeSitios } = await import('../creative/sitio');
      return aprenderDeSitios(project, input.urls, ctx.quien);
    },
  });

  // ------------------------------------------------- capa de texto
  const cambiarTextoPieza = createTool({
    id: 'cambiar-texto-pieza',
    description:
      'Edita el cartel de una pieza ya hecha sin volver a generar la imagen: titular, subtítulo, botón, posición del texto (arriba/centro/abajo), tamaño, alineación y logo. Úsala con "cámbiale el texto", "súbelo", "más grande", "centrado", "quítale el logo".',
    inputSchema: z.object({
      piezaId: z.string().describe('Id de la pieza.'),
      titular: z.string().optional().describe('Texto grande nuevo; vacío para quitarlo.'),
      cta: z.string().optional().describe('Texto del botón; vacío para quitarlo.'),
      subtitulo: z.string().optional().describe('Línea chica bajo el titular.'),
      posicion: z.enum(['arriba', 'centro', 'abajo']).optional(),
      tamano: z.enum(['chico', 'normal', 'grande']).optional(),
      alineacion: z.enum(['izquierda', 'centro']).optional(),
      logo: z.boolean().optional().describe('Poner o quitar el logo.'),
    }),
    outputSchema: z.object({ url: z.string() }),
    execute: async (input) => {
      soloOperadores(ctx, 'cambiar el texto de una pieza');
      const { cambiarTextoDePieza } = await import('../creative/capas');
      const r = await cambiarTextoDePieza({
        orgId,
        projectId: project.id,
        pieceId: input.piezaId,
        titular: input.titular ?? null,
        cta: input.cta ?? null,
        estilo: {
          subtitulo: input.subtitulo,
          posicion: input.posicion,
          tamano: input.tamano,
          alineacion: input.alineacion,
          logo: input.logo,
        },
      });
      return { url: r.url };
    },
  });

  return {
    generarTextoDePost,
    hacerPieza,
    cambiarTextoPieza,
    borrarPieza: borrarPiezaTool,
    leerSitios,
    consultarCerebro,
    verTodo,
    armarPublicacion: armarPublicacionTool,
    hacerVideo: hacerVideoTool,
    revisarVideo: revisarVideoTool,
    hacerAudio,
    hacerReel,
    estudio: estudioTool,
    consultarSuite,
    estiloDeReferencia: estiloDeMarcaFamosa,
    queSePuede,
    listarPiezas: listarPiezasTool,
    verImagen,
    editarMiNegocio,
    aprobarPieza: aprobarPiezaTool,
    olvidarFuente,
    hacerPaqueteSocial,
    fotoDeProducto,
    publicarPost,
    medidasDeRed,
    buscarEnDiseno,
    recordar,
    guardarConocimiento,
    postsRecientes,
    estadoDelProyecto,
    mandarCorreo,
    videosDelCanal,
    conversacionesPendientes,
    contestarConversacion,
    // Con la bandera abajo, WhatsApp ni siquiera entra al menú del modelo. Una
    // herramienta que va a tronar en cuanto se llame no es una salvaguarda: es
    // una promesa que el Asistente le hace al usuario y después rompe.
    ...(whatsappHabilitado() ? { mandarWhatsapp } : {}),
    leerUrl,
    buscarEnWeb,
    buscarNegocios,
    leerCompetencia,
  };
}

export { CANALES_DE_PUBLICACION };
