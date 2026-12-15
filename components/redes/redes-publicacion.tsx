'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { LOGO_RED } from './logos-redes';

/**
 * Las redes donde publica este proyecto. Luis, 15-dic: cada red con su logo
 * oficial y su propio botón glossy; se conecta UNA por una, en una ventanita
 * que solo muestra esa red, sin salir de Gossip.
 */
/** El brillo de los botones vive aquí, junto al botón. */
const ESTILO_BOTON = `
.btn-red {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 0.7rem;
  width: 100%;
  min-height: 3.75rem;
  padding: 0.7rem 0.85rem;
  border-radius: 1.1rem;
  color: #ffffff;
  text-shadow: 0 1px 1px rgba(0, 0, 0, 0.25);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.5),
    inset 0 -2px 0 rgba(0, 0, 0, 0.22),
    0 1px 1px rgba(0, 0, 0, 0.2),
    0 10px 22px -10px rgba(0, 0, 0, 0.55);
  transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1), box-shadow 160ms ease, filter 160ms ease;
}
.btn-red::before {
  content: '';
  position: absolute;
  z-index: -1;
  left: 1px; right: 1px; top: 1px;
  height: 50%;
  border-radius: 1.05rem 1.05rem 40% 40% / 1.05rem 1.05rem 12px 12px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.42), rgba(255, 255, 255, 0.05));
  pointer-events: none;
}
.btn-red:hover { filter: brightness(1.07) saturate(1.05); }
.btn-red:active {
  transform: translateY(1px) scale(0.96);
  box-shadow: inset 0 1px 0 rgba(255,255,255,.3), inset 0 3px 8px rgba(0,0,0,.3), 0 1px 1px rgba(0,0,0,.2);
}
.btn-red:disabled { cursor: default; }
@media (prefers-reduced-motion: reduce) { .btn-red { transition: none; } .btn-red:active { transform: none; } }
`;

const REDES: { id: string; nombre: string; fondo: string; logo?: React.CSSProperties }[] = [
  {
    id: 'instagram',
    nombre: 'Instagram',
    fondo: 'linear-gradient(135deg,#FEDA75 0%,#FA7E1E 22%,#D62976 50%,#962FBF 76%,#4F5BD5 100%)',
  },
  { id: 'facebook', nombre: 'Facebook', fondo: 'linear-gradient(180deg,#3b8bff 0%,#0866FF 100%)' },
  {
    id: 'tiktok',
    nombre: 'TikTok',
    fondo: 'linear-gradient(180deg,#2a2a2e 0%,#010101 100%)',
    logo: { filter: 'drop-shadow(-1.2px -1.2px 0 #25F4EE) drop-shadow(1.2px 1.2px 0 #FE2C55)' },
  },
  { id: 'youtube', nombre: 'YouTube', fondo: 'linear-gradient(180deg,#ff3b3b 0%,#E00000 100%)' },
  { id: 'x', nombre: 'X', fondo: 'linear-gradient(180deg,#2a2a2e 0%,#000 100%)' },
  { id: 'linkedin', nombre: 'LinkedIn', fondo: 'linear-gradient(180deg,#2483e0 0%,#0A66C2 100%)' },
  { id: 'threads', nombre: 'Threads', fondo: 'linear-gradient(180deg,#2a2a2e 0%,#000 100%)' },
];

function Logo({ red, style }: { red: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="h-7 w-7 shrink-0 fill-white" style={style}>
      <path d={LOGO_RED[red]} />
    </svg>
  );
}

export function RedesPublicacion({ projectId }: { projectId: string }) {
  const [redes, setRedes] = useState<Record<string, string> | null>(null);
  const [abriendo, setAbriendo] = useState<string | null>(null);
  const [quitar, setQuitar] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/projects/${projectId}/redes`, { cache: 'no-store' });
      const d = await r.json();
      setRedes(d.redes ?? {});
      if (d.error) setError(d.error);
    } catch {
      setRedes({});
    }
  }, [projectId]);

  useEffect(() => {
    cargar();
    const alVolver = () => document.visibilityState === 'visible' && cargar();
    document.addEventListener('visibilitychange', alVolver);
    return () => document.removeEventListener('visibilitychange', alVolver);
  }, [cargar]);

  // Al volver del login de la red, la ventanita se cierra sola y avisa.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('redes') === 'listo' && window.opener && window.opener !== window) {
      try {
        window.opener.postMessage({ gossip: 'redes-listo' }, window.location.origin);
      } catch {}
      window.close();
    }
    const alAviso = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.gossip === 'redes-listo') cargar();
    };
    window.addEventListener('message', alAviso);
    return () => window.removeEventListener('message', alAviso);
  }, [cargar]);

  async function conectar(red: string) {
    setAbriendo(red);
    setError(null);
    // La ventanita se abre YA (en el clic) para que el navegador no la bloquee.
    const w = 480, h = 680;
    const izq = window.screenX + Math.max(0, (window.outerWidth - w) / 2);
    const arr = window.screenY + Math.max(0, (window.outerHeight - h) / 2);
    const ventana = window.open('about:blank', 'gossip-redes', `popup,width=${w},height=${h},left=${izq},top=${arr}`);
    try {
      const r = await fetch(`/api/projects/${projectId}/redes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ red }),
      });
      const d = await r.json();
      if (!r.ok || !d.url) throw new Error(d.error || 'No se pudo abrir la conexión.');
      if (ventana && !ventana.closed) {
        ventana.location.href = d.url;
        const t = setInterval(() => {
          if (ventana.closed) {
            clearInterval(t);
            cargar();
          }
        }, 800);
      } else {
        window.location.href = d.url;
      }
    } catch (e) {
      ventana?.close();
      setError(e instanceof Error ? e.message : 'No se pudo abrir la conexión.');
    } finally {
      setAbriendo(null);
    }
  }

  async function confirmarQuitar(red: string) {
    setError(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/redes`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ red }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo quitar.');
      setQuitar(null);
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo quitar.');
    }
  }

  return (
    <Card>
      <style>{ESTILO_BOTON}</style>
      <CardContent className="space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold">Tus redes</h2>
          <p className="text-sm text-[var(--color-muted-foreground)]">
            Toca una red y entra con tu cuenta. Conéctalas una por una, cuando quieras.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {REDES.map((r) => {
            const cuenta = redes?.[r.id];
            const ok = Boolean(cuenta);
            const enQuitar = quitar === r.id;
            return (
              <div key={r.id} className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => (ok ? setQuitar(enQuitar ? null : r.id) : conectar(r.id))}
                  disabled={redes === null || abriendo !== null}
                  className="btn-red"
                  style={{ background: r.fondo }}
                  aria-label={ok ? `${r.nombre} conectada` : `Conectar ${r.nombre}`}
                >
                  <Logo red={r.id} style={r.logo} />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-[15px] font-semibold leading-tight">{r.nombre}</span>
                    <span className="block truncate text-[11px] font-medium leading-tight opacity-85">
                      {abriendo === r.id ? 'Abriendo…' : ok ? (cuenta !== 'conectada' ? cuenta : 'Conectada') : 'Conectar'}
                    </span>
                  </span>
                  {ok && (
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white text-[11px] font-bold text-[#16a34a]">
                      ✓
                    </span>
                  )}
                </button>
                {enQuitar && (
                  <div className="flex items-center justify-between gap-2 px-1 text-xs">
                    <span className="text-[var(--color-muted-foreground)]">¿Quitar {r.nombre}?</span>
                    <span className="flex gap-2">
                      <button type="button" onClick={() => setQuitar(null)} className="font-medium">
                        No
                      </button>
                      <button
                        type="button"
                        onClick={() => confirmarQuitar(r.id)}
                        className="font-semibold text-[var(--color-destructive)]"
                      >
                        Sí, quitar
                      </button>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {redes === null && <p className="text-xs text-[var(--color-muted-foreground)]">Revisando…</p>}
        {error && <p className="text-sm font-medium text-[var(--color-destructive)]">{error}</p>}
      </CardContent>
    </Card>
  );
}
