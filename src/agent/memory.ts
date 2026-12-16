import { Memory } from '@mastra/memory';
import { PostgresStore } from '@mastra/pg';
import { config } from '../config';

let cachedMemory: Memory | null = null;

/**
 * Returns the Mastra Memory instance — official thread/resource/working-memory
 * store using Postgres (same Neon DB as the rest of Gossip). Mastra creates
 * its own tables (mastra_messages, mastra_threads, mastra_resources, etc.)
 * on first use; they coexist with our custom tables.
 *
 * Semantic recall (vector + embedder) is NOT wired yet — flip on by
 * importing PgVector + an embedder and passing them here when an embeddings
 * provider key is configured.
 */
export function getMastraMemory(): Memory | null {
  if (!config.db.url) return null;
  if (cachedMemory) return cachedMemory;
  try {
    cachedMemory = new Memory({
      storage: new PostgresStore({ id: 'goossip-pg', connectionString: config.db.url }),
      // Luis, 15-dic: memoria de trabajo por proyecto (el resourceId ya es usuario:proyecto).
      options: {
        lastMessages: 20,
        workingMemory: {
          enabled: true,
          scope: 'resource',
          template: `# Lo que sé de este proyecto (memoria de trabajo)
- Lo que el usuario quiere lograr:
- Decisiones de marca que me dio (colores, tono, lo que NO quiere):
- Campañas y publicaciones en curso:
- Lo que le gustó / lo que no le gustó de mis piezas:
- Pendientes que quedamos:`,
        },
      },
    });
    return cachedMemory;
  } catch {
    return null;
  }
}

/** Stable thread+resource ids for a given Gossip user, so the agent always
 *  picks up the same conversation thread across requests/deploys. */
export function memoryIdsFor(userId: string): { resource: string; thread: string } {
  // Mastra 1.x espera { thread, resource }. Con { resourceId, threadId } la memoria
  // se ignoraba en silencio y nunca se guardó una plática (Vulcano, 15-dic-2026).
  return {
    resource: `user:${userId}`,
    thread: `user:${userId}:main`,
  };
}
