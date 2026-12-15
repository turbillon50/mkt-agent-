import Link from 'next/link';
import { IconArrowRight, IconSignal } from '@/components/icons';

export function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-[var(--color-border)]">
      <div aria-hidden className="mesh" />

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-28 lg:py-32">
        <div className="fade-up mb-6 inline-flex items-center gap-2 rounded-full border border-[var(--color-border-strong)] bg-[var(--color-card)]/60 px-3.5 py-1.5 text-xs text-[var(--color-foreground-muted)] backdrop-blur">
          <IconSignal className="h-3.5 w-3.5 text-[var(--color-primary)]" />
          <span>Estudio de campañas para redes</span>
        </div>

        <h1 className="fade-up delay-100 text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl">
          Planifica. Crea.
          <br className="hidden sm:block" /> Publica en cada red.
        </h1>

        <p className="fade-up delay-200 mt-6 max-w-2xl text-pretty text-base text-[var(--color-foreground-muted)] sm:mt-8 sm:text-lg lg:text-xl">
          Dile qué quieres vender. Gossip arma la campaña, hace cada pieza con el estilo que
          funciona esta semana en Instagram, TikTok, Facebook, X, YouTube y LinkedIn, y la publica.
        </p>

        <div className="fade-up delay-300 relative z-20 mt-10 flex flex-col items-stretch gap-3 sm:mt-12 sm:flex-row sm:items-center">
          <Link
            href="/sign-up"
            prefetch={true}
            className="btn-brand inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-[15px] font-semibold"
          >
            Empezar gratis <IconArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/sign-in"
            prefetch={true}
            className="inline-flex items-center justify-center rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-card)] px-6 py-3 text-[15px] font-medium transition-colors hover:bg-[var(--color-accent)]"
          >
            Ya tengo cuenta
          </Link>
        </div>

        <p className="fade-up delay-400 mt-7 text-xs text-[var(--color-muted-foreground)]">
          Sin tarjeta · Tendencias de cada red, cada semana · Tu marca, tus reglas
        </p>
      </div>
    </section>
  );
}
