'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

interface Linea {
  accountId: string;
  telefono: string | null;
  nombre: string | null;
  estado: string;
  qr?: string | null;
}

/** +5215564023127 → 55 6402 3127 (como se lee en México). */
function telefono(t: string | null): string {
  if (!t) return '';
  const d = t.replace(/\D/g, '').replace(/^521?/, '');
  return d.length === 10 ? `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}` : t;
}

const ESTADO: Record<string, string> = {
  ready: 'Conectada',
  qr_ready: 'Escanea el código',
  initializing: 'Preparando…',
  disconnected: 'Desconectada',
};

/**
 * WhatsApp del proyecto (wuapi). Con la línea ligada, lo que te escriben cae
 * en Chats, contestas desde ahí y las piezas pueden salir a tu Estado.
 */
export function WhatsAppLinea({ projectId }: { projectId: string }) {
  const [d, setD] = useState<{
    listo?: boolean;
    nuevasPermitidas?: boolean;
    admin?: boolean;
    linea?: Linea | null;
    disponibles?: Linea[];
    error?: string;
  } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/projects/${projectId}/whatsapp`, { cache: 'no-store' });
      setD(await r.json());
    } catch {
      setD({});
    }
  }, [projectId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Mientras se escanea, se vuelve a preguntar cada 4 s.
  useEffect(() => {
    if (d?.linea && d.linea.estado !== 'ready') {
      const t = setInterval(cargar, 4000);
      return () => clearInterval(t);
    }
  }, [d?.linea, cargar]);

  async function mandar(cuerpo: Record<string, string>) {
    setOcupado(true);
    setError(null);
    try {
      const r = await fetch(`/api/projects/${projectId}/whatsapp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      });
      const j = await r.json();
      if (!r.ok) setError(j.error ?? 'No se pudo.');
      await cargar();
    } finally {
      setOcupado(false);
    }
  }

  if (!d) return null;
  if (d.listo === false) return null;
  const linea = d.linea;

  return (
    <Card>
      <CardContent className="space-y-3 py-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">WhatsApp</h2>
            <p className="text-sm text-[var(--color-muted-foreground)]">
              Lo que te escriben cae en Chats, contestas tú desde ahí y tus piezas pueden salir a tu Estado.
            </p>
          </div>
          {linea && (
            <span className="shrink-0 rounded-full bg-[var(--color-muted)] px-2.5 py-1 text-xs font-medium">
              {ESTADO[linea.estado] ?? linea.estado}
            </span>
          )}
        </div>

        {linea ? (
          <div className="space-y-3">
            <p className="text-sm">
              <span className="font-medium">{linea.nombre ?? 'Tu línea'}</span>
              {linea.telefono ? ` · ${telefono(linea.telefono)}` : ''}
            </p>
            {linea.qr && (
              <div className="space-y-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={linea.qr} alt="Código para ligar WhatsApp" className="h-52 w-52 rounded-xl border border-[var(--color-border)]" />
                <p className="text-xs text-[var(--color-muted-foreground)]">
                  En tu cel: WhatsApp → Dispositivos vinculados → Vincular un dispositivo.
                </p>
              </div>
            )}
            <Button variant="outline" size="sm" disabled={ocupado} onClick={() => mandar({ accion: 'desligar' })}>
              Quitar de este proyecto
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {d.admin && (d.disponibles?.filter((l) => l.estado === 'ready').length ?? 0) > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[var(--color-muted-foreground)]">Elige la línea de este proyecto</p>
                {d.disponibles!.filter((l) => l.estado === 'ready').map((l) => (
                  <div key={l.accountId} className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2">
                    <span className="min-w-0 truncate text-sm">
                      <span className="font-medium">{l.nombre ?? 'Línea'}</span>
                      <span className="text-[var(--color-muted-foreground)]"> · {telefono(l.telefono)}</span>
                    </span>
                    <Button size="sm" disabled={ocupado} onClick={() => mandar({ accion: 'ligar', accountId: l.accountId })}>
                      Usar aquí
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {d.nuevasPermitidas ? (
              <Button disabled={ocupado} onClick={() => mandar({ accion: 'nueva' })}>
                Conectar mi WhatsApp
              </Button>
            ) : (
              !d.admin && (
                <p className="text-sm text-[var(--color-muted-foreground)]">
                  Tu agencia te deja lista la línea de WhatsApp. Pídesela y aparece aquí.
                </p>
              )
            )}
          </div>
        )}
        {(error || d.error) && <p className="text-sm text-[var(--color-destructive)]">{error ?? d.error}</p>}
      </CardContent>
    </Card>
  );
}
