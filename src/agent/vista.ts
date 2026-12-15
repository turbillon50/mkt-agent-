import 'server-only';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/client';
import { posts, type Project, type ProjectBrandKit } from '../db/schema';

/**
 * Los OJOS de Gossip: todo lo del proyecto en una sola vista.
 * Luis, 15-dic: "que pueda ver todo". La versión corta entra siempre en las
 * instrucciones (para que nunca contradiga lo que hay); la larga la da la
 * herramienta ver-todo, con ids para que pueda actuar sobre cada cosa.
 */
export interface VistaProyecto {
  redes: Record<string, string>;
  whatsapp: boolean;
  kit: { completo: boolean; logo: boolean; colores: string[]; tono: string | null };
  cerebro: { total: number; titulos: string[] };
  piezas: {
    total: number;
    porEstado: Record<string, number>;
    ultimas: Array<{ id: string; red: string; estado: string; titular: string; url: string | null; creada: string }>;
  };
  posts: Array<{ red: string; texto: string; cuando: string | null; url: string | null }>;
  leadsSinContactar: number;
}

const NOMBRE: Record<string, string> = {
  instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', x: 'X',
  youtube: 'YouTube', linkedin: 'LinkedIn', threads: 'Threads',
};

export async function vistaDelProyecto(
  orgId: string,
  project: Project,
  kit: ProjectBrandKit | null,
  detalle = false,
): Promise<VistaProyecto> {
  const [redes, whatsapp, fuentes, piezas, ultimosPosts, leads] = await Promise.all([
    import('../channels/uploadpost').then((m) => m.redesConectadas(project.id)).catch(() => ({}) as Record<string, string>),
    import('../channels/wuapi').then((m) => Boolean(m.cuentaDe(project))).catch(() => false),
    import('../creative/cerebro').then((m) => m.fuentesDelProyecto(project)).catch(() => []),
    import('../creative/repo').then((m) => m.listarPiezas(orgId, project.id, { limite: 200 })).catch(() => []),
    db
      .select({ platform: posts.platform, text: posts.text, publishedAt: posts.publishedAt, externalUrl: posts.externalUrl })
      .from(posts)
      .where(and(eq(posts.orgId, orgId), eq(posts.projectId, project.id)))
      .orderBy(desc(posts.createdAt))
      .limit(detalle ? 8 : 3)
      .catch(() => []),
    import('../assistant/guia')
      .then((m) => m.pendientesDelProyecto({ orgId, project, kit }))
      .then((g) => g.leadsSinContactar)
      .catch(() => 0),
  ]);

  const porEstado: Record<string, number> = {};
  for (const p of piezas) porEstado[p.estado] = (porEstado[p.estado] ?? 0) + 1;

  return {
    redes,
    whatsapp,
    kit: {
      completo: Boolean(kit?.logoUrl && (kit?.paleta?.length ?? 0) > 0),
      logo: Boolean(kit?.logoUrl),
      colores: (kit?.paleta ?? []).map((c) => c.hex),
      tono: kit?.tono ?? null,
    },
    cerebro: { total: fuentes.length, titulos: fuentes.slice(0, detalle ? 25 : 8).map((f) => f.title ?? f.source ?? 'Nota') },
    piezas: {
      total: piezas.length,
      porEstado,
      ultimas: piezas
        .filter((p) => p.estado !== 'descartada')
        .slice(0, detalle ? 15 : 0)
        .map((p) => {
          const capas = (p.metadata as { capas?: { titular?: string } })?.capas;
          return {
            id: p.id,
            red: p.red,
            estado: p.estado,
            titular: String(capas?.titular ?? p.brief ?? '').slice(0, 80),
            url: p.url,
            creada: p.createdAt.toISOString().slice(0, 10),
          };
        }),
    },
    posts: ultimosPosts.map((x) => ({
      red: x.platform,
      texto: String(x.text ?? '').slice(0, 90),
      cuando: x.publishedAt ? x.publishedAt.toISOString().slice(0, 16) : null,
      url: x.externalUrl ?? null,
    })),
    leadsSinContactar: leads,
  };
}

/** La versión corta para las instrucciones: lo que Gossip SIEMPRE sabe. */
export function vistaComoTexto(v: VistaProyecto, base: string): string {
  const redes = Object.entries(v.redes).map(([r, c]) => `${NOMBRE[r] ?? r}${c && c !== 'conectada' ? ` (${c})` : ''}`);
  const estados = Object.entries(v.piezas.porEstado).map(([e, n]) => `${n} ${e}`).join(', ');
  return [
    '## Cómo está el proyecto ahora (medido en este momento; esto manda sobre lo que recuerdes)',
    `- Redes conectadas para publicar: ${redes.length ? redes.join(', ') : 'ninguna todavía (se conectan en Conexiones)'}.`,
    `- WhatsApp: ${v.whatsapp ? 'con línea propia' : 'sin línea ligada'}.`,
    `- Mi negocio: ${v.kit.logo ? 'con logo' : 'sin logo'}, ${v.kit.colores.length ? `colores ${v.kit.colores.join(' ')}` : 'sin colores'}${v.kit.tono ? `, tono "${v.kit.tono.slice(0, 80)}"` : ''}.`,
    `- Cerebro: ${v.cerebro.total} fuentes${v.cerebro.titulos.length ? ` (${v.cerebro.titulos.slice(0, 6).join('; ')})` : ''}.`,
    `- Piezas: ${v.piezas.total}${estados ? ` (${estados})` : ''}.`,
    `- Leads sin contactar: ${v.leadsSinContactar}.`,
    v.posts.length ? `- Último publicado: ${v.posts.map((p) => `${NOMBRE[p.red] ?? p.red} ${p.cuando ?? ''}`).join('; ')}.` : '- Aún no se ha publicado nada.',
    `- Ligas de la app: Conexiones ${base}/conexiones · Estudio ${base}/contenido?vista=piezas · Cerebro ${base}/conocimiento · Mi negocio ${base}/marca · Chats ${base}/conversaciones · Leads ${base}/leads.`,
  ].join('\n');
}
