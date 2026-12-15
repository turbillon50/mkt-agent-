import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ProjectHeader } from '@/components/projects/project-header';
import { guardProject } from '@/components/projects/project-guard';
import { KnowledgeForm } from '@/components/projects/knowledge-form';
import { KnowledgeImport } from '@/components/projects/knowledge-import';
import { SubirFuentes } from '@/components/projects/subir-fuentes';
import { ListaCerebro } from '@/components/projects/lista-cerebro';
import { listKnowledge } from '@/lib/data';
import { formatDate } from '@/lib/utils';
import { listProjectAccounts } from '@/src/projects/connections';

export const dynamic = 'force-dynamic';

/**
 * Lo que tu vendedor sabe del negocio. Es de donde saca las respuestas cuando
 * no hay catálogo conectado: si no está aquí, no lo dice.
 */
export default async function ConocimientoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await guardProject(id, 'conocimiento');
  if ('denied' in guard) return guard.denied;
  const { project, projectRole, orgId } = guard.ctx;

  const [rows, cuentas] = await Promise.all([
    listKnowledge(orgId).catch(() => []),
    listProjectAccounts(orgId, id).catch(() => []),
  ]);
  // De dónde se puede traer hoy: lo que este proyecto tenga conectado de verdad.
  const conectadas = cuentas.filter((c) => c.status === 'connected').map((c) => c.platform);

  return (
    <div className="space-y-5">
      <ProjectHeader
        projectId={id}
        name={project.name}
        kind={project.kind}
        role={projectRole}
        section="Cerebro y fuentes"
        description="Lo que el estudio sabe de tu negocio: tus textos, precios, preguntas frecuentes y fuentes. De aquí saca el contenido y contesta sin inventar."
      />

      {guard.ctx.can('operar') && (
        <>
          <SubirFuentes projectId={id} />
          <KnowledgeImport projectId={id} conectadas={conectadas} />
          <KnowledgeForm projectId={id} />
        </>
      )}

      <ListaCerebro
        projectId={id}
        puedeBorrar={guard.ctx.can('operar')}
        filas={rows
          .filter((k) => !k.campaignId || k.campaignId === id)
          .map((k) => ({
            id: k.id,
            title: k.title,
            content: k.content,
            source: k.source,
            createdAt: new Date(k.createdAt).toISOString(),
          }))}
      />
    </div>
  );
}
