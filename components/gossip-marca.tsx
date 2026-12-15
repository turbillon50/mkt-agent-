import * as React from 'react';

/**
 * La marca de Gossip: dos globos de plática encimados — el chisme es siempre
 * entre dos. Al frente el cobalto con brillo; atrás el grafito. Sin letras:
 * una marca de una sola letra está prohibida en la casa.
 *
 * `tono="oscuro"` aclara el globo de atrás para fondos negros.
 * Gemelos en estático: public/icon.svg, public/icon-maskable.svg.
 */
export function GossipMarca({
  className,
  tono = 'claro',
}: {
  className?: string;
  tono?: 'claro' | 'oscuro';
}) {
  const id = React.useId().replace(/:/g, '');
  const atrasA = tono === 'oscuro' ? '#d9dde6' : '#3a3e47';
  const atrasB = tono === 'oscuro' ? '#9aa1ae' : '#121418';
  const borde = tono === 'oscuro' ? '#111214' : '#ffffff';
  return (
    <svg className={className} viewBox="0 0 32 32" role="img" aria-label="Gossip">
      <defs>
        <linearGradient id={`c${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5B74FF" />
          <stop offset="0.55" stopColor="#2F49E3" />
          <stop offset="1" stopColor="#1F34B8" />
        </linearGradient>
        <linearGradient id={`i${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={atrasA} />
          <stop offset="1" stopColor={atrasB} />
        </linearGradient>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#i${id})`}
        d="M15 11.5h8.5a5.5 5.5 0 0 1 5.5 5.5v3.5a5.5 5.5 0 0 1-3.2 5v3.1a.6.6 0 0 1-1 .45L21.3 26H15a5.5 5.5 0 0 1-5.5-5.5V17a5.5 5.5 0 0 1 5.5-5.5z"
      />
      <path
        fill={`url(#c${id})`}
        stroke={borde}
        strokeWidth="1.8"
        paintOrder="stroke"
        d="M9 3.5h8.5a6 6 0 0 1 6 6v4a6 6 0 0 1-6 6h-5.8l-4.6 3.6a.6.6 0 0 1-1-.47V19A6 6 0 0 1 3 13.5v-4a6 6 0 0 1 6-6z"
      />
      <path
        fill={`url(#b${id})`}
        d="M9 4.6h8.5a4.9 4.9 0 0 1 4.9 4.9v.3c-3 1.3-7.2 1.9-11 1.6-2.9-.2-5-.8-7-1.7a4.9 4.9 0 0 1 4.6-5.1z"
      />
    </svg>
  );
}

/** Marca + nombre. El nombre va en minúsculas, apretado y pesado. */
export function GossipLogo({
  className = '',
  marca = 'h-8 w-8',
  texto = 'text-[22px]',
  tono = 'claro',
}: {
  className?: string;
  marca?: string;
  texto?: string;
  tono?: 'claro' | 'oscuro';
}) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <GossipMarca className={`${marca} shrink-0`} tono={tono} />
      <span
        className={`${texto} font-extrabold leading-none tracking-[-0.045em] ${tono === 'oscuro' ? 'text-white' : 'text-[var(--color-foreground)]'}`}
      >
        gossip
      </span>
    </span>
  );
}
