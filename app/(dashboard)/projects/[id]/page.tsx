import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { IconCheck } from '@/components/icons';
import { guardProject } from '@/components/projects/project-guard';
import { AsistenteEmbebido } from '@/components/assistant/asistente-embebido';
import { projectHome } from '@/src/projects/home';
import { tendencias } from '@/src/creative/tendencias';

export const dynamic = 'force-dynamic';

/**
 * El Inicio del proyecto: el CENTRO DE MANDO (corrida 7).
 *
 * Lo que había era una lista de cinco pendientes y seis ceros. Luis lo dijo
 * así: *"en un nuevo proyecto no se ve todo lo que tenemos de conexiones y
 * demás; el chat y todas las herramientas deben ser visibles y funcionar"*.
 * Un panel que solo enseña lo que FALTA esconde lo que la app sabe hacer, y
 * quien entra el primer día se va creyendo que compró un tablero vacío.
 *
 * El orden de arriba abajo es el orden en que alguien decide qué hacer:
 *   1. dónde estoy y qué puedo lanzar ahora (cabecera con acciones),
 *   2. con qué cuento (la franja de conexiones, TODAS),
 *   3. a quién le pregunto (el Asistente, a la vista y no detrás de ⌘K),
 *   4. cómo voy (cuatro números que sí se miran),
 *   5. con qué herramientas (el grid, cada una con su estado),
 *   6. qué pasó (la bitácora).
 *
 * Los números son `count(*)`. Cero se muestra como cero.
 */
export default async function ProjectHomePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const guard = await guardProject(id, 'inicio');
  if ('denied' in guard) return guard.denied;
  const { project, projectRole, can } = guard.ctx;

  const { numbers, checklist, listos } = await projectHome(project);
  const base = `/projects/${project.id}`;
  const faltan = checklist.filter((s) => !s.done);

  return (
    <div className="space-y-5">
      {/* ------------------------------------------------------------- hero */}
      <header className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--color-muted-foreground)]">
            {project.name}
            {project.city ? ` · ${project.city}` : ''}
          </p>
          <h1 className="text-[2rem] font-semibold leading-[1.05] sm:text-[2.6rem]">Planifica. Crea. Publica.</h1>
          <p className="max-w-[52ch] text-[15px] text-[var(--color-muted-foreground)]">
            Dile al Asistente qué quieres vender o contar. Arma cada pieza con el estilo que funciona esta semana en cada red.
          </p>
        </div>
        {can('operar') && (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" className="btn-brand h-10 rounded-xl px-4">
              <Link href={`${base}/campanas`}>Nueva campaña</Link>
            </Button>
            <Button asChild size="sm" variant="outline" className="h-10 rounded-xl px-4">
              <Link href={`${base}/contenido`}>Ir al estudio</Link>
            </Button>
          </div>
        )}
      </header>

      {/*
        `lg:items-start` y no el estirado por omisión.

        Sin él, las dos columnas se igualan a la más alta y el Asistente —que es
        una caja de chat vacía en un proyecto nuevo— crecía hasta los 620 px con
        medio metro de blanco adentro. Se vio en la captura de 1440 y se veía
        exactamente como lo que es: una caja sin terminar.

        Y de 1250 px para arriba la columna del Asistente DESAPARECE: ahí
        Gossip ya está abierto en su propia columna (corrida 8), y dejar el
        embebido sería enseñar el mismo chat dos veces en la misma pantalla,
        con dos historiales que se pintan por separado. La caja se esconde y la
        rejilla se vuelve de una columna para que el centro de mando —los
        números, las herramientas, la actividad— use todo el ancho que queda.

        Abajo de 1250 no cambia nada de la corrida 7: el embebido sigue siendo
        la columna ancha del Inicio, que es donde el chat tiene que verse sin
        descubrir un atajo de teclado.
      */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start panel:grid-cols-1">
        <div className="panel:hidden">
          <AsistenteEmbebido projectId={project.id} nombre={project.name} puedeOperar={can('operar')} />
        </div>

        <div className="space-y-4">
          <TendenciasMini base={base} />
          {/*
            Solo lo que tiene algo. Cuatro ceros en fila no dicen nada y
            parecen maqueta: si todo está en cero, el bloque no se pinta.
          */}
          {(() => {
            const cifras = [
              { label: 'Leads sin contactar', valor: numbers.sinContactar, href: `${base}/leads`, destacar: true },
              { label: 'Conversaciones abiertas', valor: numbers.conversacionesAbiertas, href: `${base}/conversaciones`, destacar: false },
              { label: 'Por aprobar', valor: numbers.accionesPendientes, href: `${base}/contenido?vista=semana`, destacar: true },
              { label: 'Programados', valor: numbers.postsProgramados, href: `${base}/contenido`, destacar: false },
            ].filter((c) => c.valor > 0);
            if (!cifras.length) return null;
            return (
              <section className="grid grid-cols-2 gap-3">
                {cifras.map((c) => (
                  <Numero key={c.label} label={c.label} valor={c.valor} href={c.href} destacar={c.destacar} />
                ))}
              </section>
            );
          })()}

          {/*
            La lista de arranque se queda, pero ENCOGIDA y solo con lo que
            falta: es útil el primer día y estorba el día treinta. Cuando está
            completa se dice en una línea y no ocupa media pantalla.
          */}
          <Card>
            <CardContent className="space-y-2 py-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold">Para arrancar</h2>
                <span className="text-xs text-[var(--color-muted-foreground)]">
                  {listos} de {checklist.length}
                </span>
              </div>
              {faltan.length === 0 ? (
                <p className="flex items-center gap-2 text-xs text-[var(--color-muted-foreground)]">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--color-success)]/15 text-[var(--color-success)]">
                    <IconCheck className="h-3 w-3" />
                  </span>
                  Este proyecto está completo. Tu vendedor ya puede trabajar solo.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {faltan.map((paso) => (
                    <li key={paso.id} className="flex items-center gap-2">
                      <span className="h-4 w-4 shrink-0 rounded-full border border-dashed border-[var(--color-border)]" />
                      <span className="min-w-0 flex-1 truncate text-xs" title={paso.help}>
                        {paso.label}
                      </span>
                      <Link
                        href={paso.href}
                        className="shrink-0 text-xs font-medium text-[var(--color-primary)] hover:underline"
                      >
                        {paso.cta}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {projectRole === 'lector' && (
        <p className="text-xs text-[var(--color-muted-foreground)]">
          En este proyecto miras sin cambiar nada.
        </p>
      )}
    </div>
  );
}

function Numero({
  label,
  valor,
  href,
  destacar = false,
}: {
  label: string;
  valor: number;
  href: string;
  destacar?: boolean;
}) {
  return (
    <Link href={href}>
      <Card
        className={
          destacar
            ? 'h-full border-[var(--color-primary)]/40 transition-colors hover:border-[var(--color-primary)]'
            : 'h-full transition-colors hover:border-[var(--color-primary)]/40'
        }
      >
        <CardContent className="py-4">
          <p className="text-2xl font-semibold tabular-nums">{valor}</p>
          <p className="text-[11px] leading-tight text-[var(--color-muted-foreground)]">{label}</p>
        </CardContent>
      </Card>
    </Link>
  );
}

const RED: Record<string, string> = {
  tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', x: 'X', linkedin: 'LinkedIn', threads: 'Threads',
};

/** Lo que funciona esta semana, en tres renglones. El detalle vive en Estudio. */
async function TendenciasMini({ base }: { base: string }) {
  const ts = (await tendencias()).filter((t) => ['tiktok', 'instagram', 'x'].includes(t.red));
  if (!ts.length) return null;
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Tendencias de esta semana</h2>
          <Link href={`${base}/contenido?vista=tendencias`} className="text-xs font-medium hover:underline">
            Ver todas
          </Link>
        </div>
        <ul className="divide-y divide-[var(--color-border)]">
          {ts.map((t) => (
            <li key={t.red} className="py-2.5">
              <p className="text-[13px] font-semibold">{RED[t.red] ?? t.red}</p>
              <p className="line-clamp-2 text-[13px] text-[var(--color-muted-foreground)]">
                {t.datos.formatos?.[0] ?? t.datos.resumen}
              </p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
