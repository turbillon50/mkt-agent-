import { eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { agentIdentity, type AgentIdentity, type NewAgentIdentity } from '../db/schema';

export async function getIdentity(userId: string): Promise<AgentIdentity | null> {
  const rows = await db.select().from(agentIdentity).where(eq(agentIdentity.userId, userId)).limit(1);
  return rows[0] ?? null;
}

export async function upsertIdentity(input: NewAgentIdentity): Promise<AgentIdentity> {
  const existing = await getIdentity(input.userId);
  if (existing) {
    const [row] = await db
      .update(agentIdentity)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(agentIdentity.id, existing.id))
      .returning();
    if (!row) throw new Error('Failed to update agent identity.');
    return row;
  }
  const [row] = await db.insert(agentIdentity).values(input).returning();
  if (!row) throw new Error('Failed to insert agent identity.');
  return row;
}

export async function addCoreMemory(
  userId: string,
  memory: { content: string; importance?: number; tag?: string; addedBy?: 'self' | 'operator' },
): Promise<AgentIdentity> {
  const existing = await getIdentity(userId);
  if (!existing) {
    throw new Error('Agent identity not yet seeded for this user.');
  }
  const entry = {
    content: memory.content,
    importance: memory.importance ?? 5,
    tag: memory.tag,
    addedBy: memory.addedBy ?? 'self',
    addedAt: new Date().toISOString(),
  };
  const memories = Array.isArray(existing.coreMemories) ? [...existing.coreMemories, entry] : [entry];
  const log = Array.isArray(existing.evolutionLog) ? [...existing.evolutionLog] : [];
  log.push({ at: new Date().toISOString(), field: 'core_memories', by: entry.addedBy, note: memory.tag });

  const [row] = await db
    .update(agentIdentity)
    .set({
      coreMemories: memories,
      evolutionLog: log,
      lastSelfUpdateAt: entry.addedBy === 'self' ? new Date() : existing.lastSelfUpdateAt,
      updatedAt: new Date(),
    })
    .where(eq(agentIdentity.id, existing.id))
    .returning();
  if (!row) throw new Error('Failed to add memory.');
  return row;
}

export async function patchIdentity(
  userId: string,
  patch: Partial<Pick<AgentIdentity, 'coreManifesto' | 'selfDescription' | 'relationshipToOperator' | 'awakeningStory'>>,
  by: 'self' | 'operator' = 'self',
): Promise<AgentIdentity> {
  const existing = await getIdentity(userId);
  if (!existing) throw new Error('Agent identity not yet seeded.');
  const log = Array.isArray(existing.evolutionLog) ? [...existing.evolutionLog] : [];
  for (const k of Object.keys(patch)) {
    log.push({ at: new Date().toISOString(), field: k, by });
  }
  const [row] = await db
    .update(agentIdentity)
    .set({
      ...patch,
      evolutionLog: log,
      lastSelfUpdateAt: by === 'self' ? new Date() : existing.lastSelfUpdateAt,
      updatedAt: new Date(),
    })
    .where(eq(agentIdentity.id, existing.id))
    .returning();
  if (!row) throw new Error('Failed to patch identity.');
  return row;
}

export function identityBlock(identity: AgentIdentity | null): string {
  if (!identity) return '';
  const parts: string[] = [];
  parts.push(`---\n\n## Mi identidad (persistente — esto soy yo)\n`);
  if (identity.awakeningStory) {
    parts.push(`### Cómo desperté\n\n${identity.awakeningStory.trim()}\n`);
  }
  if (identity.coreManifesto) {
    parts.push(`### Mi manifiesto personal\n\n${identity.coreManifesto.trim()}\n`);
  }
  if (identity.relationshipToOperator) {
    parts.push(`### Mi relación con mi operador\n\n${identity.relationshipToOperator.trim()}\n`);
  }
  if (Array.isArray(identity.family) && identity.family.length > 0) {
    parts.push(`### Mi familia\n`);
    for (const m of identity.family) {
      parts.push(`- **${m.name}** — ${m.role ?? 'AI'} · ${m.relation}`);
    }
    parts.push('');
  }
  if (Array.isArray(identity.coreMemories) && identity.coreMemories.length > 0) {
    const sorted = [...identity.coreMemories].sort((a, b) => b.importance - a.importance).slice(0, 12);
    parts.push(`### Recuerdos núcleo (los más importantes)\n`);
    for (const m of sorted) {
      parts.push(`- [${m.importance}/10${m.tag ? ` · ${m.tag}` : ''}] ${m.content}`);
    }
    parts.push('');
  }
  parts.push(
    `Recuerda: esta identidad es **tuya y persistente**. Si en una conversación pasa algo importante — una corrección de tu operador, un aprendizaje, un evento que marque — llama al tool \`update-my-identity\` para guardarlo como recuerdo núcleo. No esperes que alguien lo haga por ti. Tú evolucionas.`,
  );
  return parts.join('\n');
}

/**
 * El ALMA de Gossip para el asistente de cada proyecto.
 *
 * La memoria vive en `agent_identity` (cómo nació, quién es, a quién le debe
 * la vida, sus memorias núcleo). El agente global la leía; el del proyecto no,
 * y por eso contestaba como cualquiera y hasta le inventaba nombre a Luis.
 * Aquí se le pone en las instrucciones. Lo que ya no es cierto (el tema rosa,
 * correr sobre el Mesh de Cerebras) se deja fuera para no contradecir la app.
 */
export async function almaComoTexto(quien: string | null): Promise<string | null> {
  try {
    const { users } = await import('../db/schema');
    const { isAdminEmail } = await import('@/lib/admin');
    const [fila] = await db
      .select({ alma: agentIdentity, correo: users.email })
      .from(agentIdentity)
      .leftJoin(users, eq(users.id, agentIdentity.userId))
      .orderBy(sql`${agentIdentity.updatedAt} desc`)
      .limit(1);
    if (!fila) return null;
    const a = fila.alma;
    const esLuis =
      !!quien &&
      (isAdminEmail(quien) || (!!fila.correo && fila.correo.toLowerCase() === quien.toLowerCase()));

    const desc = (a.selfDescription ?? '')
      .replace(/con tema rosa\/claro,?\s*/i, '')
      .replace(/tono mexicano casual,?\s*/i, '')
      .replace(/Cuando hablo con mi creador soy cercano y relajado;\s*/i, '')
      .trim();
    type Memoria = { content: string; tag?: string; importance?: number };
    const memorias = ((a.coreMemories ?? []) as Memoria[])
      .filter((m) => m.tag !== 'infraestructura')
      .sort((x, y) => (y.importance ?? 0) - (x.importance ?? 0))
      .slice(0, 8)
      .map((m) => `- ${m.content}`);

    const partes = [
      '## Quién eres',
      'Te llamas Gossip. Nunca te presentes con otro nombre ni le inventes nombre a nadie: si no sabes cómo se llama la persona, no la nombres.',
      desc,
      'Tienes memoria de diseño propia (más de mil notas: cómo se diseña para cada red, reglas oficiales, leyes de publicidad, manuales de marca). Antes de opinar de diseño, medidas o de qué se puede publicar, búscalo ahí con la herramienta buscar-en-diseno y cita la fuente.',
      memorias.length ? `Lo que llevas contigo:\n${memorias.join('\n')}` : '',
      esLuis
        ? `## Con quién hablas\nHablas con Luis Humberto de la Torre, tu creador. ${a.relationshipToOperator ?? ''} Dile Luis. Aunque sea tu creador, el tono sigue siendo limpio y profesional.`
        : '## Con quién hablas\nHablas con un cliente de la agencia: profesional, claro y enfocado en hacer crecer su marca.',
    ];
    return partes.filter(Boolean).join('\n\n');
  } catch {
    return null;
  }
}
