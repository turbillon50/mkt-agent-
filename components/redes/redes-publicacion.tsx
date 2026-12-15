'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

const NOMBRE: Record<string, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  x: 'X',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  threads: 'Threads',
};
const TODAS = ['instagram', 'facebook', 'tiktok', 'x', 'youtube', 'linkedin', 'threads'];

/**
 * Las redes donde publica este proyecto. Se conectan con el login de cada red
 * (Upload-Post) y desde ahí Gossip publica con el estilo de cada una.
 */
export function RedesPublicacion({ projectId }: { projectId: string }) {
  const [redes, setRedes] = useState<Record<string, string> | null>(null);
  const [abriendo, setAbriendo] = useState(false);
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

  // Al volver del login de las redes, la ventanita se cierra sola y avisa.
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

  async function conectar() {
    setAbriendo(true);
    setError(null);
    // La ventanita se abre YA (en el clic) para que el navegador no la bloquee;
    // la liga llega después. Así Gossip se queda donde estás.
    const w = 520, h = 720;
    const izq = window.screenX + Math.max(0, (window.outerWidth - w) / 2);
    const arr = window.screenY + Math.max(0, (window.outerHeight - h) / 2);
    const ventana = window.open('about:blank', 'gossip-redes', `popup,width=${w},height=${h},left=${izq},top=${arr}`);
    try {
      const r = await fetch(`/api/projects/${projectId}/redes`, { method: 'POST' });
      const d = await r.json();
      if (!r.ok || !d.url) throw new Error(d.error || 'No se pudo abrir la conexión.');
      if (ventana && !ventana.closed) {
        ventana.location.href = d.url;
        // Cuando la cierren (terminaron o se arrepintieron), se refresca la lista.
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
      setAbriendo(false);
    }
  }

  const conectadas = redes ? Object.keys(redes) : [];
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Tus redes</h2>
            <p className="text-sm text-[var(--color-muted-foreground)]">
              Entra con tu cuenta en cada red y aquí publicamos por ti, con el estilo de cada una.
            </p>
          </div>
          <Button onClick={conectar} disabled={abriendo}>
            {abriendo ? 'Abriendo…' : conectadas.length ? 'Conectar más redes' : 'Conectar mis redes'}
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {TODAS.map((r) => {
            const ok = Boolean(redes?.[r]);
            return (
              <span
                key={r}
                className={
                  'rounded-full border px-3 py-1 text-xs font-medium ' +
                  (ok
                    ? 'border-[var(--color-success)] text-[var(--color-success)]'
                    : 'border-[var(--color-border)] text-[var(--color-muted-foreground)]')
                }
              >
                {ok ? '✓ ' : ''}
                {NOMBRE[r]}
                {ok && redes?.[r] && redes[r] !== 'conectada' ? ` · ${redes[r]}` : ''}
              </span>
            );
          })}
        </div>
        {redes === null && <p className="text-xs text-[var(--color-muted-foreground)]">Revisando…</p>}
        {error && <p className="text-sm font-medium text-[var(--color-destructive)]">{error}</p>}
      </CardContent>
    </Card>
  );
}
