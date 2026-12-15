import { Suspense } from 'react';
import { ConnectionsBoard } from '@/components/projects/connections-board';
import { RedesPublicacion } from '@/components/redes/redes-publicacion';
import { WhatsAppLinea } from '@/components/redes/whatsapp-linea';
import { ProjectHeader } from '@/components/projects/project-header';
import { guardProject } from '@/components/projects/project-guard';

export const dynamic = 'force-dynamic';

export default async function ConexionesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await guardProject(id, 'conexiones');
  if ('denied' in guard) return guard.denied;
  const { project, projectRole } = guard.ctx;

  return (
    <div className="space-y-5">
      <ProjectHeader
        projectId={id}
        name={project.name}
        kind={project.kind}
        role={projectRole}
        section="Conexiones"
        description="Tus redes para publicar y los canales por donde te llegan clientes."
      />
      <RedesPublicacion projectId={id} />
      <WhatsAppLinea projectId={id} />
      {/* `useSearchParams` lee la vuelta de Facebook: Next exige el Suspense. */}
      <Suspense>
        <ConnectionsBoard projectId={id} />
      </Suspense>
    </div>
  );
}
