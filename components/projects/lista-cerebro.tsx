'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';

type Fila = { id: string; title: string | null; content: string; source: string | null; createdAt: string };

/** Lo que Gossip ya sabe de este proyecto, con su ✕ para quitarlo. */
export function ListaCerebro({ projectId, filas, puedeBorrar }: { projectId: string; filas: Fila[]; puedeBorrar: boolean }) {
  const router = useRouter();
  const [lista, setLista] = useState(filas);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);

  async function borrar(id: string) {
    setLista((l) => l.filter((f) => f.id !== id));
    setBorrando(null);
    await fetch(`/api/projects/${projectId}/knowledge/fuentes`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }).catch(() => undefined);
    router.refresh();
  }

  if (!lista.length) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-[var(--color-muted-foreground)]">
          Todavía no le has dado nada. Sube tus documentos o pega tus links arriba.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-2">
      <p className="px-1 text-xs font-medium uppercase tracking-[0.14em] text-[var(--color-muted-foreground)]">
        Lo que ya sabe · {lista.length}
      </p>
      {lista.map((k) => {
        const esLink = k.source?.startsWith('http') && !k.source.includes('blob.vercel-storage.com');
        return (
          <Card key={k.id}>
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  onClick={() => setAbierta(abierta === k.id ? null : k.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-semibold">{k.title ?? 'Sin título'}</p>
                  <p className="truncate text-xs text-[var(--color-muted-foreground)]">
                    {esLink ? k.source : k.source ? 'Archivo' : 'Nota'} ·{' '}
                    {new Date(k.createdAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}
                  </p>
                </button>
                {puedeBorrar &&
                  (borrando === k.id ? (
                    <span className="flex shrink-0 gap-2 text-xs">
                      <button type="button" onClick={() => setBorrando(null)}>
                        No
                      </button>
                      <button type="button" onClick={() => borrar(k.id)} className="font-semibold text-[var(--color-destructive)]">
                        Quitar
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-label="Quitar del Cerebro"
                      onClick={() => setBorrando(k.id)}
                      className="shrink-0 rounded-full px-2 text-[var(--color-muted-foreground)] hover:text-[var(--color-destructive)]"
                    >
                      ✕
                    </button>
                  ))}
              </div>
              {abierta === k.id && (
                <p className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap text-sm">{k.content}</p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
