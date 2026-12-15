'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

type Res = { nombre: string; ok: boolean; nota: string | null };

/**
 * Darle de comer al Cerebro: arrastra o elige archivos (PDF, Word, Excel,
 * PowerPoint, fotos, texto) y/o pega links de tus páginas. Gossip los lee y
 * los usa como fuente de verdad para todo lo que hace.
 */
export function SubirFuentes({ projectId }: { projectId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [archivos, setArchivos] = useState<File[]>([]);
  const [links, setLinks] = useState('');
  const [encima, setEncima] = useState(false);
  const [estado, setEstado] = useState<string | null>(null);
  const [res, setRes] = useState<Res[] | null>(null);
  const [kit, setKit] = useState<string[]>([]);

  const agregar = (lista: FileList | null) => {
    if (!lista) return;
    setArchivos((a) => [...a, ...Array.from(lista)].slice(0, 20));
  };

  async function estudiar() {
    const ligas = links
      .split(/[\s,]+/)
      .map((l) => l.trim())
      .filter((l) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+/.test(l))
      .map((l) => (l.startsWith('http') ? l : `https://${l}`));
    if (!archivos.length && !ligas.length) return;
    setRes(null);
    setKit([]);
    try {
      const subidos: Array<{ nombre: string; url: string; mime: string; size: number }> = [];
      if (archivos.length) {
        const { upload } = await import('@vercel/blob/client');
        for (const [i, f] of archivos.entries()) {
          setEstado(`Subiendo ${i + 1} de ${archivos.length}: ${f.name}`);
          const b = await upload(`proyectos/${projectId}/cerebro/${f.name}`, f, {
            access: 'public',
            handleUploadUrl: `/api/projects/${projectId}/asistente/adjuntos`,
            multipart: f.size > 8 * 1024 * 1024,
          });
          subidos.push({ nombre: f.name, url: b.url, mime: f.type || b.contentType || '', size: f.size });
        }
      }
      setEstado('Gossip está estudiando…');
      const r = await fetch(`/api/projects/${projectId}/knowledge/fuentes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archivos: subidos, links: ligas }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'No se pudo estudiar.');
      setRes(d.resultados ?? []);
      setKit(d.kit ?? []);
      setArchivos([]);
      setLinks('');
      router.refresh();
    } catch (e) {
      setRes([{ nombre: 'Error', ok: false, nota: e instanceof Error ? e.message : 'No se pudo.' }]);
    } finally {
      setEstado(null);
    }
  }

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold">Dale de comer a Gossip</h2>
          <p className="text-sm text-[var(--color-muted-foreground)]">
            Sube PDFs, Word, Excel, PowerPoint, fotos o lo que tengas, y pega los links de tus páginas. Lo estudia y lo usa
            para todo lo que hace.
          </p>
        </div>

        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setEncima(true);
          }}
          onDragLeave={() => setEncima(false)}
          onDrop={(e) => {
            e.preventDefault();
            setEncima(false);
            agregar(e.dataTransfer.files);
          }}
          className={
            'flex w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors ' +
            (encima
              ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5'
              : 'border-[var(--color-border)] hover:bg-[var(--color-accent)]/50')
          }
        >
          <span className="text-2xl" aria-hidden>
            ⇪
          </span>
          <span className="text-sm font-semibold">Arrastra aquí tus archivos o toca para elegir</span>
          <span className="text-xs text-[var(--color-muted-foreground)]">Hasta 20 a la vez</span>
        </button>
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.md,.json,.jpg,.jpeg,.png,.webp,.heic,image/*"
          onChange={(e) => {
            agregar(e.target.files);
            e.target.value = '';
          }}
        />

        {archivos.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {archivos.map((f, i) => (
              <li
                key={`${f.name}-${i}`}
                className="flex items-center gap-2 rounded-full border border-[var(--color-border)] px-3 py-1 text-xs"
              >
                <span className="max-w-[14rem] truncate">{f.name}</span>
                <button
                  type="button"
                  aria-label={`Quitar ${f.name}`}
                  onClick={() => setArchivos((a) => a.filter((_, j) => j !== i))}
                  className="text-[var(--color-muted-foreground)]"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        <textarea
          value={links}
          onChange={(e) => setLinks(e.target.value)}
          rows={2}
          placeholder="Pega tus links: vliving.site, instancelabs.click…"
          className="w-full resize-none rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-2 text-sm outline-none focus:border-[var(--color-primary)]"
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={estudiar} disabled={Boolean(estado) || (!archivos.length && !links.trim())}>
            {estado ? 'Estudiando…' : 'Que lo estudie'}
          </Button>
          {estado && <span className="text-xs text-[var(--color-muted-foreground)]">{estado}</span>}
        </div>

        {res && (
          <ul className="space-y-1 text-sm">
            {res.map((r, i) => (
              <li key={i} className={r.ok ? '' : 'text-[var(--color-destructive)]'}>
                {r.ok ? '✓' : '✕'} <span className="font-medium">{r.nombre}</span>
                {r.nota ? <span className="text-[var(--color-muted-foreground)]"> — {r.nota}</span> : null}
              </li>
            ))}
            {kit.length > 0 && (
              <li className="text-[var(--color-muted-foreground)]">También tomé tu {kit.join(' y ')} para Mi negocio.</li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
