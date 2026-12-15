'use client';

import { useEffect } from 'react';

/**
 * Háptica de la casa: cada botón se SIENTE al picarlo en el celular.
 *
 * Android: `navigator.vibrate`. iPhone (Safari 18+): no hay vibrate, pero un
 * <input type="checkbox" switch> da un toque del motor háptico cuando cambia;
 * se tiene uno escondido y se activa con su <label> en cada toque.
 * Solo con dedo (pointerType touch) y solo en cosas que se pican.
 */
export function Haptica() {
  useEffect(() => {
    let label: HTMLLabelElement | null = null;
    const esIOS = /iP(hone|ad|od)/.test(navigator.userAgent);
    if (esIOS) {
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.id = 'gossip-haptica';
      input.style.cssText = 'position:fixed;opacity:0;pointer-events:none;width:1px;height:1px;left:-10px;top:-10px';
      label = document.createElement('label');
      label.htmlFor = input.id;
      label.style.cssText = input.style.cssText;
      document.body.append(input, label);
    }
    const alPicar = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const t = (e.target as HTMLElement | null)?.closest(
        'button, a[href], [role="button"], [role="tab"], select, summary, [data-haptica]',
      );
      if (!t || (t as HTMLButtonElement).disabled) return;
      if (typeof navigator.vibrate === 'function') navigator.vibrate(8);
      else label?.click();
    };
    document.addEventListener('pointerdown', alPicar, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', alPicar);
      label?.previousElementSibling?.remove();
      label?.remove();
    };
  }, []);
  return null;
}
