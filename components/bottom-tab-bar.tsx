'use client';

import { usePathname, useRouter } from 'next/navigation';
import { IconHome, IconChat, IconFile, IconMegaphone, IconSparkles } from '@/components/icons';
import { cn } from '@/lib/utils';
import { useProjects } from './projects-provider';
import { canSeeSection, type ProjectSection } from '@/src/projects/types';

/**
 * La barra de abajo en celular (Ley de la Casa §6 y §14): cristal total,
 * cuatro destinos y el Asistente en el centro con lugar propio. El menú
 * completo vive en la hamburguesa de arriba.
 */
const IZQ: Array<{ section: ProjectSection; label: string; Icon: React.ElementType }> = [
  { section: 'inicio', label: 'Crear', Icon: IconHome },
  { section: 'contenido', label: 'Estudio', Icon: IconFile },
];
const DER: Array<{ section: ProjectSection; label: string; Icon: React.ElementType }> = [
  { section: 'campanas', label: 'Campañas', Icon: IconMegaphone },
  { section: 'conversaciones', label: 'Chats', Icon: IconChat },
];

export function BottomTabBar({ onMore: _onMore }: { onMore: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { active } = useProjects();

  const armar = (xs: typeof IZQ) =>
    active
      ? xs
          .filter((t) => canSeeSection(active.role, t.section))
          .map((t) => ({
            ...t,
            href: t.section === 'inicio' ? `/projects/${active.id}` : `/projects/${active.id}/${t.section}`,
          }))
      : [];

  const izq = active ? armar(IZQ) : [{ ...IZQ[0], href: '/projects', label: 'Proyectos' }];
  const der = armar(DER);

  const estaActiva = (href: string, esInicio: boolean) =>
    esInicio ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  const Pestana = ({ href, label, Icon, section }: (typeof izq)[number]) => {
    const activo = estaActiva(href, section === 'inicio');
    return (
      <button
        key={href}
        onClick={() => router.push(href)}
        aria-current={activo ? 'page' : undefined}
        className={cn(
          'flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-2xl transition-colors',
          activo ? 'text-[var(--color-foreground)]' : 'text-[var(--color-muted-foreground)]',
        )}
      >
        <Icon className="h-5 w-5" />
        <span className={cn('text-[11px] leading-none', activo ? 'font-semibold' : 'font-medium')}>{label}</span>
        <span
          aria-hidden
          className={cn('h-[2px] w-4 rounded-full transition-colors', activo ? 'bg-[var(--color-foreground)]' : 'bg-transparent')}
        />
      </button>
    );
  };

  return (
    <nav className="tabbar-safe fixed inset-x-0 bottom-0 z-40 md:hidden" aria-label="Navegación principal">
      <div className="mx-3 mb-2 flex items-center justify-between gap-1 rounded-[24px] border border-white/60 bg-white/55 px-2 py-1.5 shadow-[0_1px_2px_rgba(17,18,20,0.08),0_12px_32px_-12px_rgba(17,18,20,0.25)] backdrop-blur-2xl backdrop-saturate-150">
        {izq.map((t) => (
          <Pestana key={t.href} {...t} />
        ))}
        {active && (
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('gossip:abrir-asistente'))}
            aria-label="Abrir el Asistente"
            className="btn-brand mx-1 grid h-12 w-12 shrink-0 place-items-center rounded-full text-white"
          >
            <IconSparkles className="h-5 w-5" />
          </button>
        )}
        {der.map((t) => (
          <Pestana key={t.href} {...t} />
        ))}
      </div>
    </nav>
  );
}
