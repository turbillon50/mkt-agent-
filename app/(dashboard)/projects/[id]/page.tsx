import { guardProject } from '@/components/projects/project-guard';

export const dynamic = 'force-dynamic';

/**
 * Crear. La pantalla ES el chat con Gossip (lo pinta el shell a lo ancho,
 * ver AssistantPanel `pagina`). Luis: "esto debe vivir en un chat, no en una
 * gaceta de noticias". Aquí solo se cuida el acceso.
 */
export default async function ProjectHomePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await guardProject(id, 'inicio');
  if ('denied' in guard) return guard.denied;
  return null;
}
