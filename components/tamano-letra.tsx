'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Tamaño de letra ajustable desde el menú (regla institucional de la casa,
 * Luis 14-dic-2026). Todo Gossip está en rem: cambiar el tamaño de la raíz
 * agranda o achica la app entera sin romper nada. Se guarda en este navegador.
 */
const TAMANOS = [
  { id: 'chica', etiqueta: 'A', px: 14, nombre: 'Letra chica' },
  { id: 'normal', etiqueta: 'A', px: 16, nombre: 'Letra normal' },
  { id: 'grande', etiqueta: 'A', px: 18, nombre: 'Letra grande' },
] as const;

export const TAMANO_BOOT = `try{var t=localStorage.getItem('gossip:letra');var m={chica:14,normal:16,grande:18};if(t&&m[t])document.documentElement.style.fontSize=m[t]+'px'}catch(e){}`;

export function TamanoLetra() {
  const [actual, setActual] = useState<string>('normal');
  useEffect(() => {
    try {
      setActual(localStorage.getItem('gossip:letra') || 'normal');
    } catch {
      /* sin almacenamiento: se queda normal */
    }
  }, []);
  const elegir = (id: string, px: number) => {
    setActual(id);
    document.documentElement.style.fontSize = `${px}px`;
    try {
      localStorage.setItem('gossip:letra', id);
    } catch {
      /* nada */
    }
  };
  return (
    <div className="sidebar-label flex items-center gap-1" role="group" aria-label="Tamaño de letra">
      {TAMANOS.map((t, i) => (
        <button
          key={t.id}
          type="button"
          title={t.nombre}
          aria-label={t.nombre}
          aria-pressed={actual === t.id}
          onClick={() => elegir(t.id, t.px)}
          className={cn(
            'grid h-8 w-8 place-items-center rounded-lg border font-semibold leading-none transition-colors',
            actual === t.id
              ? 'border-[var(--color-foreground)] text-[var(--color-foreground)]'
              : 'border-[var(--color-border)] text-[var(--color-muted-foreground)]',
          )}
          style={{ fontSize: `${12 + i * 3}px` }}
        >
          {t.etiqueta}
        </button>
      ))}
    </div>
  );
}
