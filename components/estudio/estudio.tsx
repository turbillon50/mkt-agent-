'use client';

/**
 * EL ESTUDIO DE PRODUCCIÓN de Gossip (Luis, 15-dic: "quiero un estudio de
 * grabación", InstanceStudio + Gossip en una sola app).
 *
 *   Mesa        — qué vas a hacer: anuncio con voz (producción por tomas) o
 *                 una herramienta rápida (reel animado, carrusel, historia…).
 *   Producción  — guion por tomas editable → producir → línea de tiempo con
 *                 cada toma (rehacer solo esa) → montaje por red → reproductor.
 *   Producciones — lo que ya se produjo, con reproductor.
 *
 * El motor es el de InstanceStudio (studio-api); aquí solo se dirige.
 */
import * as React from 'react';
import { Medio } from '@/components/medio';
import { useToast } from '@/components/ui/toast-provider';
import { cn } from '@/lib/utils';

type Red = { id: string; nombre: string; forma: string };
type Voz = { id: string; nombre: string; tipo: string };
type ResumenProd = { id: string; titulo: string; url: string | null; estado: string; redes: string[]; creada: string };
type Toma = {
  n: number;
  duracion: number;
  texto?: string | null;
  locucion?: string | null;
  prompt_visual?: string;
  prompt_video?: string;
  movimiento?: string;
  encuadre?: string;
  luz?: string;
  clave?: string | null;
  clip?: string | null;
};
type Produccion = {
  id: string;
  estado: string;
  paso: string | null;
  error: string | null;
  estimado: number | null;
  peticion: string;
  opciones: Record<string, any>;
  guion: (Record<string, any> & { tomas: Toma[]; cierre?: { titulo?: string; cta?: string } }) | null;
  tomas: Toma[];
  videos: { titulo: string; red: string | null; url: string | null }[];
  url: string | null;
};

const HERRAMIENTAS = [
  { id: 'produccion', nombre: 'Anuncio con voz', detalle: 'Guion por tomas, voz, letreros y montaje para cada red', tono: 'from-[#1f36c9] to-[#4a63ff]', grande: true },
  { id: 'reel', nombre: 'Reel animado', detalle: 'Texto que entra en movimiento, con tu marca', tono: 'from-[#0f172a] to-[#334155]' },
  { id: 'carrusel', nombre: 'Carrusel', detalle: 'Portada, láminas y cierre', tono: 'from-[#0f172a] to-[#334155]' },
  { id: 'historia', nombre: 'Historia', detalle: 'Vertical 9:16, una idea fuerte', tono: 'from-[#0f172a] to-[#334155]' },
  { id: 'cartel', nombre: 'Cartel', detalle: 'Evento, dato o cita', tono: 'from-[#0f172a] to-[#334155]' },
  { id: 'ficha', nombre: 'Ficha con datos', detalle: 'Precio, m², fechas en chips', tono: 'from-[#0f172a] to-[#334155]' },
  { id: 'anuncio', nombre: 'Anuncio A/B', detalle: 'La misma foto, varios mensajes', tono: 'from-[#0f172a] to-[#334155]' },
  { id: 'presentacion', nombre: 'Presentación', detalle: 'Láminas 16:9 y PDF', tono: 'from-[#0f172a] to-[#334155]' },
  { id: 'voz', nombre: 'Voz y podcast', detalle: 'Locución o episodio narrado', tono: 'from-[#0f172a] to-[#334155]' },
] as const;
type HerramientaId = (typeof HERRAMIENTAS)[number]['id'];

const ESTILO = `
.est-tile{position:relative;isolation:isolate;overflow:hidden;color:#fff;border-radius:1.25rem;text-align:left;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 -2px 0 rgba(0,0,0,.25),0 12px 26px -14px rgba(15,23,42,.6);
  transition:transform 160ms cubic-bezier(.16,1,.3,1),filter 160ms ease}
.est-tile::before{content:'';position:absolute;z-index:-1;left:1px;right:1px;top:1px;height:46%;border-radius:1.2rem 1.2rem 40% 40%/1.2rem 1.2rem 14px 14px;
  background:linear-gradient(180deg,rgba(255,255,255,.28),rgba(255,255,255,0))}
.est-tile:hover{filter:brightness(1.08)}
.est-tile:active{transform:translateY(1px) scale(.97)}
.est-tile[aria-pressed=true]{outline:3px solid color-mix(in oklab,var(--color-primary) 55%,white);outline-offset:2px}
.est-chip{white-space:nowrap;border-radius:999px;padding:.4rem .8rem;font-size:.8rem;border:1px solid var(--color-border);background:var(--color-card);transition:all 140ms ease}
.est-chip[aria-pressed=true]{background:var(--color-primary);border-color:var(--color-primary);color:#fff;box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.est-paso{display:flex;align-items:center;gap:.45rem;font-size:.78rem;color:var(--color-muted-foreground)}
.est-paso[data-on=true]{color:var(--color-foreground);font-weight:600}
.est-paso i{width:.55rem;height:.55rem;border-radius:999px;background:var(--color-border)}
.est-paso[data-on=true] i{background:var(--color-primary)}
.est-paso[data-done=true] i{background:color-mix(in oklab,var(--color-primary) 45%,white)}
@media (prefers-reduced-motion:reduce){.est-tile{transition:none}.est-tile:active{transform:none}}
`;

function Icono({ id, className }: { id: string; className?: string }) {
  const p = { className, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, viewBox: '0 0 24 24' };
  switch (id) {
    case 'produccion':
      return (<svg {...p}><rect x="3" y="6" width="13" height="12" rx="2.5" /><path d="m16 10 5-3v10l-5-3" /><circle cx="7.5" cy="10.5" r="1.2" /></svg>);
    case 'reel':
      return (<svg {...p}><rect x="6" y="2.5" width="12" height="19" rx="3" /><path d="M10 9.5v5l4-2.5z" /></svg>);
    case 'carrusel':
      return (<svg {...p}><rect x="6" y="5" width="12" height="14" rx="2" /><path d="M3 7v10M21 7v10" /></svg>);
    case 'historia':
      return (<svg {...p}><rect x="7" y="2.5" width="10" height="19" rx="2.5" /><path d="M10 6h4" /></svg>);
    case 'cartel':
      return (<svg {...p}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h5" /></svg>);
    case 'ficha':
      return (<svg {...p}><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M7 15h3M12 15h5M7 9h10" /></svg>);
    case 'anuncio':
      return (<svg {...p}><path d="M4 10v4h3l6 4V6l-6 4z" /><path d="M17 9a4 4 0 0 1 0 6" /></svg>);
    case 'presentacion':
      return (<svg {...p}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M12 16v4M8 20h8" /></svg>);
    case 'voz':
      return (<svg {...p}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>);
    default:
      return null;
  }
}

async function pedir<T = any>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error || 'No salió.');
  return d as T;
}

export function EstudioProduccion({ projectId, puedeEditar, nombreProyecto }: { projectId: string; puedeEditar: boolean; nombreProyecto: string }) {
  const [elegida, setElegida] = React.useState<HerramientaId | null>(null);
  const [abierta, setAbierta] = React.useState<string | null>(null);
  const [catalogo, setCatalogo] = React.useState<{ listo: boolean; redes: Red[]; voces: Voz[]; producciones: ResumenProd[] } | null>(null);

  const recargar = React.useCallback(() => {
    pedir(`/api/projects/${projectId}/produccion`).then(setCatalogo).catch(() => undefined);
  }, [projectId]);
  React.useEffect(() => {
    recargar();
  }, [recargar]);

  if (abierta) {
    return (
      <>
        <style>{ESTILO}</style>
        <VistaProduccion projectId={projectId} piezaId={abierta} puedeEditar={puedeEditar} volver={() => { setAbierta(null); recargar(); }} />
      </>
    );
  }

  return (
    <div className="space-y-8">
      <style>{ESTILO}</style>

      <section className="space-y-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">¿Qué vas a producir?</h2>
            <p className="text-sm text-[var(--color-muted-foreground)]">Todo sale con la marca de {nombreProyecto} y queda en tus piezas para aprobar o publicar.</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {HERRAMIENTAS.map((h) => (
            <button
              key={h.id}
              type="button"
              aria-pressed={elegida === h.id}
              disabled={!puedeEditar}
              onClick={() => setElegida(elegida === h.id ? null : h.id)}
              className={cn('est-tile bg-gradient-to-br p-4', h.tono, 'grande' in h && h.grande ? 'col-span-2 min-h-[8.5rem] md:row-span-2 md:min-h-[12rem]' : 'min-h-[7.5rem]')}
            >
              <Icono id={h.id} className={cn('mb-3', 'grande' in h && h.grande ? 'h-9 w-9' : 'h-6 w-6')} />
              <div className={cn('font-semibold', 'grande' in h && h.grande ? 'text-xl' : 'text-[0.95rem]')}>{h.nombre}</div>
              <div className="mt-1 text-xs leading-snug text-white/75">{h.detalle}</div>
            </button>
          ))}
        </div>
      </section>

      {elegida === 'produccion' ? (
        <NuevaProduccion
          projectId={projectId}
          redes={catalogo?.redes ?? []}
          voces={catalogo?.voces ?? []}
          listo={catalogo?.listo ?? true}
          alCrear={(id) => { setElegida(null); setAbierta(id); }}
        />
      ) : elegida ? (
        <HerramientaRapida key={elegida} projectId={projectId} tipo={elegida} voces={catalogo?.voces ?? []} />
      ) : null}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--color-muted-foreground)]">Producciones</h2>
        {!catalogo ? (
          <div className="h-24 animate-pulse rounded-3xl bg-[var(--color-muted)]" />
        ) : catalogo.producciones.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[var(--color-border)] p-6 text-sm text-[var(--color-muted-foreground)]">
            Aquí van a quedar tus anuncios producidos, con su guion y sus tomas. Empieza con <b>Anuncio con voz</b>.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {catalogo.producciones.map((p) => (
              <button key={p.id} type="button" onClick={() => setAbierta(p.id)} className="group overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] text-left transition hover:shadow-md">
                <div className="relative aspect-[9/16] bg-[#0b0b0f]">
                  {p.url ? (
                    <Medio url={p.url} controles={false} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center p-3 text-center text-xs text-white/70">
                      {p.estado === 'pendiente' ? 'En producción o esperando tu guion' : p.estado}
                    </div>
                  )}
                </div>
                <div className="space-y-1 p-2.5">
                  <div className="line-clamp-2 text-xs font-medium">{p.titulo}</div>
                  <div className="text-[0.7rem] text-[var(--color-muted-foreground)]">{p.redes.length} {p.redes.length === 1 ? 'red' : 'redes'} · {new Date(p.creada).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ nueva */

function NuevaProduccion({ projectId, redes, voces, listo, alCrear }: { projectId: string; redes: Red[]; voces: Voz[]; listo: boolean; alCrear: (id: string) => void }) {
  const { push } = useToast();
  const [peticion, setPeticion] = React.useState('');
  const [elegidas, setElegidas] = React.useState<string[]>(['ig_reel']);
  const [duracion, setDuracion] = React.useState(15);
  const [voz, setVoz] = React.useState('ara');
  const [musicaIa, setMusicaIa] = React.useState(false);
  const [enviando, setEnviando] = React.useState(false);

  const alternar = (id: string) => setElegidas((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id].slice(0, 6)));

  const arrancar = async () => {
    setEnviando(true);
    try {
      const r = await pedir<{ id: string }>(`/api/projects/${projectId}/produccion`, { peticion, redes: elegidas, duracion, voz, musicaIa });
      alCrear(r.id);
    } catch (e) {
      push({ title: 'No arrancó', description: e instanceof Error ? e.message : undefined, variant: 'error' });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <section className="space-y-5 rounded-3xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 md:p-6">
      <div>
        <h3 className="text-base font-semibold">Anuncio con voz</h3>
        <p className="text-sm text-[var(--color-muted-foreground)]">Lo cuentas en una o dos frases. Te escribo el guion por tomas, lo revisas y lo produzco.</p>
      </div>
      {!listo ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">El motor de producción no está conectado ahora mismo.</p> : null}
      <textarea
        value={peticion}
        onChange={(e) => setPeticion(e.target.value)}
        rows={3}
        placeholder="Ej. Anuncio para la preventa de departamentos frente al mar en Tulum: entrega 2027, desde 2.9 MDP, que agenden visita."
        className="w-full resize-none rounded-2xl border border-[var(--color-border)] bg-transparent p-3 text-sm outline-none focus:border-[var(--color-primary)]"
      />
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">Para qué redes</div>
        <div className="flex flex-wrap gap-2">
          {redes.map((r) => (
            <button key={r.id} type="button" aria-pressed={elegidas.includes(r.id)} onClick={() => alternar(r.id)} className="est-chip">
              {r.nombre} <span className="opacity-60">{r.forma}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">Duración</div>
          <div className="flex flex-wrap gap-2">
            {[10, 15, 20, 30].map((s) => (
              <button key={s} type="button" aria-pressed={duracion === s} onClick={() => setDuracion(s)} className="est-chip">{s} s</button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">Voz en off</div>
          <select value={voz} onChange={(e) => setVoz(e.target.value)} className="h-10 w-full rounded-xl border border-[var(--color-border)] bg-transparent px-3 text-sm">
            {voces.map((v) => (
              <option key={v.id} value={v.id}>{v.nombre} · {v.tipo}</option>
            ))}
          </select>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[var(--color-border)] p-3 md:col-span-2">
          <input type="checkbox" checked={musicaIa} onChange={(e) => setMusicaIa(e.target.checked)} className="mt-1" />
          <span className="text-sm">
            <b>Música compuesta</b>
            <span className="block text-xs text-[var(--color-muted-foreground)]">Prende la máquina del estudio unos minutos (~10 centavos de dólar). Sin esto va solo voz; si la marca subió música, se usa esa.</span>
          </span>
        </label>
      </div>
      <div className="flex justify-end">
        <button type="button" disabled={enviando || peticion.trim().length < 8 || !elegidas.length} onClick={arrancar} className="btn-brand inline-flex h-11 items-center rounded-xl px-6 text-sm font-semibold disabled:opacity-50">
          {enviando ? 'Escribiendo el guion…' : 'Escribir el guion'}
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ vista */

const PASOS = [
  { id: 'guion', nombre: 'Guion' },
  { id: 'produccion', nombre: 'Tomas y voz' },
  { id: 'montaje', nombre: 'Montaje' },
  { id: 'listo', nombre: 'Listo' },
];

function pasoDe(p: Produccion | null): string {
  if (!p) return 'guion';
  if (p.estado === 'listo') return 'listo';
  if (p.estado === 'revisar' || !p.guion) return 'guion';
  if ((p.paso ?? '').includes('montando') || (p.paso ?? '').includes('montar')) return 'montaje';
  return 'produccion';
}

function VistaProduccion({ projectId, piezaId, puedeEditar, volver }: { projectId: string; piezaId: string; puedeEditar: boolean; volver: () => void }) {
  const { push } = useToast();
  const [p, setP] = React.useState<Produccion | null>(null);
  const [guion, setGuion] = React.useState<Produccion['guion']>(null);
  const [sucio, setSucio] = React.useState(false);
  const [ocupado, setOcupado] = React.useState<string | null>(null);
  const [red, setRed] = React.useState(0);
  const url = `/api/projects/${projectId}/produccion/${piezaId}`;

  const cargar = React.useCallback(async () => {
    try {
      const d = await pedir<Produccion>(url);
      setP(d);
      setGuion((g) => (sucio && g ? g : d.guion));
    } catch (e) {
      push({ title: 'No la pude abrir', description: e instanceof Error ? e.message : undefined, variant: 'error' });
    }
  }, [url, sucio, push]);

  React.useEffect(() => {
    cargar();
  }, [cargar]);

  const trabajando = p ? ['en_cola', 'produciendo'].includes(p.estado) || (p.estado === 'revisar' && !p.guion) : true;
  React.useEffect(() => {
    if (!trabajando) return;
    const t = setInterval(cargar, 5000);
    return () => clearInterval(t);
  }, [trabajando, cargar]);

  const accion = async (a: string, extra: Record<string, unknown> = {}) => {
    setOcupado(a + (extra.n ?? ''));
    try {
      if (a === 'producir' && sucio) {
        await pedir(url, { accion: 'guion', guion });
        setSucio(false);
      }
      const d = await pedir<Produccion>(url, { accion: a, ...extra });
      setP(d);
      if (a === 'guion') {
        setGuion(d.guion);
        setSucio(false);
        push({ title: 'Guion guardado', variant: 'success' });
      }
    } catch (e) {
      push({ title: 'No se pudo', description: e instanceof Error ? e.message : undefined, variant: 'error' });
    } finally {
      setOcupado(null);
    }
  };

  const cambiarToma = (n: number, campo: keyof Toma, valor: string) => {
    setGuion((g) => (g ? { ...g, tomas: g.tomas.map((t) => (t.n === n ? { ...t, [campo]: valor } : t)) } : g));
    setSucio(true);
  };
  const cambiarCierre = (campo: 'titulo' | 'cta', valor: string) => {
    setGuion((g) => (g ? { ...g, cierre: { ...(g.cierre ?? {}), [campo]: valor } } : g));
    setSucio(true);
  };

  const paso = pasoDe(p);
  const idx = PASOS.findIndex((x) => x.id === paso);
  const editable = puedeEditar && p?.estado === 'revisar' && !!guion;
  const listo = p?.estado === 'listo';
  const videos = p?.videos ?? [];
  const tomas = (p?.tomas ?? []).map((t) => ({ ...t, ...(guion?.tomas.find((g) => g.n === t.n) ?? {}), clave: t.clave, clip: t.clip }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={volver} className="text-sm text-[var(--color-muted-foreground)] hover:text-[var(--color-foreground)]">← Estudio</button>
        <div className="flex flex-wrap items-center gap-4">
          {PASOS.map((s, i) => (
            <span key={s.id} className="est-paso" data-on={i === idx} data-done={i < idx}><i />{s.nombre}</span>
          ))}
        </div>
      </div>

      <div className="rounded-3xl border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">Lo que pediste</div>
        <p className="mt-1 text-sm">{p?.peticion ?? '…'}</p>
        {p && !listo ? (
          <div className={cn('mt-3 flex items-center gap-2 text-sm', p.estado === 'error' ? 'text-red-700' : 'text-[var(--color-primary)]')}>
            {trabajando ? <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--color-primary)]" /> : null}
            {p.estado === 'error'
              ? `Falló: ${p.error ?? 'sin detalle'}`
              : p.estado === 'revisar' && p.guion
                ? 'Tu guion está listo. Cámbiale lo que quieras y dale Producir.'
                : `${p.paso ?? 'Trabajando'}${p.estimado ? ` · faltan ~${Math.max(1, Math.round(p.estimado / 60))} min` : ''}`}
          </div>
        ) : null}
      </div>

      {listo && videos.length ? (
        <section className="grid gap-6 xl:grid-cols-[20rem_1fr]">
          <div className="mx-auto w-full max-w-[20rem] space-y-3">
            <div className="overflow-hidden rounded-3xl bg-[#0b0b0f] shadow-xl">
              {videos[red]?.url ? <Medio url={videos[red]!.url!} className="w-full" /> : null}
            </div>
            {videos.length > 1 ? (
              <div className="flex flex-wrap gap-2">
                {videos.map((v, i) => (
                  <button key={i} type="button" aria-pressed={red === i} onClick={() => setRed(i)} className="est-chip">{v.titulo.split('·').pop()?.trim() || v.red}</button>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {videos[red]?.url ? <a href={videos[red]!.url!} download className="btn-vidrio inline-flex h-9 items-center rounded-xl px-4 text-sm">Descargar</a> : null}
              {puedeEditar ? (
                <button type="button" disabled={!!ocupado} onClick={() => accion('remontar')} className="btn-vidrio inline-flex h-9 items-center rounded-xl px-4 text-sm disabled:opacity-50">
                  {ocupado === 'remontar' ? 'Montando…' : 'Volver a montar'}
                </button>
              ) : null}
            </div>
            <p className="text-xs text-[var(--color-muted-foreground)]">Quedó en tus piezas: desde ahí se aprueba y se publica.</p>
          </div>
          <LineaDeTiempo tomas={tomas} puedeEditar={puedeEditar} ocupado={ocupado} rehacer={(n) => accion('rehacer-toma', { n })} />
        </section>
      ) : null}

      {guion && !listo ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold">Guion por tomas</h3>
            <span className="text-xs text-[var(--color-muted-foreground)]">{guion.tomas.length} tomas · {guion.duracion ?? ''} s</span>
          </div>
          <div className="space-y-3">
            {guion.tomas.map((t) => {
              const hecha = p?.tomas.find((x) => x.n === t.n);
              return (
                <div key={t.n} className="grid gap-3 rounded-3xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 md:grid-cols-[4.5rem_1fr]">
                  <div className="flex items-start gap-3 md:flex-col">
                    <div className="relative aspect-[9/16] w-16 overflow-hidden rounded-xl bg-[var(--color-muted)] md:w-full">
                      {hecha?.clip ? <Medio url={hecha.clip} controles={false} className="h-full w-full object-cover" /> : hecha?.clave ? <img src={hecha.clave} alt="" className="h-full w-full object-cover" /> : <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-[var(--color-muted-foreground)]">{t.n}</span>}
                    </div>
                    <div className="text-xs text-[var(--color-muted-foreground)]">Toma {t.n} · {Number(t.duracion).toFixed(1)} s</div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Campo etiqueta="Letrero en pantalla" valor={t.texto ?? ''} editable={editable} onChange={(v) => cambiarToma(t.n, 'texto', v)} />
                    <Campo etiqueta="Lo que dice la voz" valor={t.locucion ?? ''} editable={editable} onChange={(v) => cambiarToma(t.n, 'locucion', v)} />
                    <div className="text-xs text-[var(--color-muted-foreground)] md:col-span-2">
                      <span className="font-medium text-[var(--color-foreground)]">Se ve:</span> plano {t.encuadre ?? 'medio'}{t.movimiento ? ` · cámara: ${t.movimiento}` : ''}{t.luz ? ` · ${t.luz}` : ''}
                      <details className="mt-1">
                        <summary className="cursor-pointer select-none text-[var(--color-primary)]">Indicación de la imagen (va en inglés para la IA)</summary>
                        <div className="mt-2">
                          <Campo etiqueta="Qué pinta la IA" valor={t.prompt_visual ?? ''} editable={editable} largo onChange={(v) => cambiarToma(t.n, 'prompt_visual', v)} />
                        </div>
                      </details>
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="grid gap-3 rounded-3xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 md:grid-cols-2">
              <Campo etiqueta="Cierre: título" valor={guion.cierre?.titulo ?? ''} editable={editable} onChange={(v) => cambiarCierre('titulo', v)} />
              <Campo etiqueta="Cierre: botón" valor={guion.cierre?.cta ?? ''} editable={editable} onChange={(v) => cambiarCierre('cta', v)} />
            </div>
          </div>
          {editable ? (
            <div className="sticky bottom-3 flex justify-end gap-2 rounded-2xl bg-[var(--color-background)]/80 p-2 backdrop-blur">
              {sucio ? (
                <button type="button" disabled={!!ocupado} onClick={() => accion('guion', { guion })} className="btn-vidrio inline-flex h-11 items-center rounded-xl px-5 text-sm disabled:opacity-50">
                  {ocupado === 'guion' ? 'Guardando…' : 'Guardar cambios'}
                </button>
              ) : null}
              <button type="button" disabled={!!ocupado} onClick={() => accion('producir')} className="btn-brand inline-flex h-11 items-center rounded-xl px-6 text-sm font-semibold disabled:opacity-50">
                {ocupado === 'producir' ? 'Mandando a producir…' : 'Producir'}
              </button>
            </div>
          ) : null}
        </section>
      ) : !p ? (
        <div className="h-48 animate-pulse rounded-3xl bg-[var(--color-muted)]" />
      ) : null}
    </div>
  );
}

function Campo({ etiqueta, valor, editable, onChange, largo }: { etiqueta: string; valor: string; editable: boolean; onChange: (v: string) => void; largo?: boolean }) {
  return (
    <label className="block space-y-1">
      <span className="text-[0.7rem] font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">{etiqueta}</span>
      {editable ? (
        <textarea value={valor} onChange={(e) => onChange(e.target.value)} rows={largo ? 4 : 3} className="w-full resize-none rounded-xl border border-[var(--color-border)] bg-transparent p-2.5 text-sm outline-none focus:border-[var(--color-primary)]" />
      ) : (
        <p className="text-sm">{valor || '—'}</p>
      )}
    </label>
  );
}

function LineaDeTiempo({ tomas, puedeEditar, ocupado, rehacer }: { tomas: Toma[]; puedeEditar: boolean; ocupado: string | null; rehacer: (n: number) => void }) {
  const total = tomas.reduce((s, t) => s + Number(t.duracion || 0), 0) || 1;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold">Línea de tiempo</h3>
        <p className="text-sm text-[var(--color-muted-foreground)]">Cada toma con su letrero y su voz. Si una no te gusta, rehaz solo esa: las demás se quedan.</p>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-[var(--color-muted)]">
        {tomas.map((t, i) => (
          <div key={t.n} style={{ width: `${(Number(t.duracion) / total) * 100}%` }} className={cn('h-full', i % 2 ? 'bg-[var(--color-primary)]' : 'bg-[color-mix(in_oklab,var(--color-primary)_55%,white)]')} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3 md:grid-cols-4 2xl:grid-cols-5">
        {tomas.map((t) => (
          <div key={t.n} className="overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)]">
            <div className="relative aspect-[9/16] bg-[#0b0b0f]">
              {t.clip ? <Medio url={t.clip} controles={false} className="h-full w-full object-cover" /> : t.clave ? <img src={t.clave} alt="" className="h-full w-full object-cover" /> : null}
              <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[0.7rem] text-white">{t.n} · {Number(t.duracion).toFixed(1)} s</span>
            </div>
            <div className="space-y-1.5 p-2.5">
              {t.texto ? <div className="text-xs font-semibold">{t.texto}</div> : null}
              {t.locucion ? <div className="text-xs text-[var(--color-muted-foreground)]">“{t.locucion}”</div> : null}
              {puedeEditar ? (
                <button type="button" disabled={!!ocupado} onClick={() => rehacer(t.n)} className="btn-vidrio mt-1 inline-flex h-8 w-full items-center justify-center rounded-lg text-xs disabled:opacity-50">
                  {ocupado === `rehacer-toma${t.n}` ? 'Rehaciendo…' : 'Rehacer esta toma'}
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- rápidas */

function HerramientaRapida({ projectId, tipo, voces }: { projectId: string; tipo: HerramientaId; voces: Voz[] }) {
  const { push } = useToast();
  const h = HERRAMIENTAS.find((x) => x.id === tipo)!;
  const [f, setF] = React.useState<Record<string, string>>({ red: 'instagram', voz: 'ara' });
  const [laminas, setLaminas] = React.useState<{ titular: string; subtitulo: string }[]>([{ titular: '', subtitulo: '' }, { titular: '', subtitulo: '' }, { titular: '', subtitulo: '' }]);
  const [haciendo, setHaciendo] = React.useState(false);
  const [hecho, setHecho] = React.useState<{ piezas: { id: string; url: string | null }[]; pdf?: string | null } | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const lista = (s?: string) => (s ?? '').split(/\n|,/).map((x) => x.trim()).filter(Boolean);

  const hacer = async () => {
    setHaciendo(true);
    setHecho(null);
    try {
      const cuerpo: Record<string, unknown> = { tipo, ...f };
      if (tipo === 'reel') cuerpo.lista = lista(f.lista);
      if (tipo === 'ficha' || tipo === 'cartel') cuerpo.datos = lista(f.datos);
      if (tipo === 'carrusel' || tipo === 'presentacion') cuerpo.laminas = laminas.filter((l) => l.titular.trim());
      if (tipo === 'cartel' && f.plantilla) cuerpo.plantilla = f.plantilla;
      const r = await pedir<{ piezas: { id: string; url: string | null }[]; pdf?: string | null }>(`/api/projects/${projectId}/estudio`, cuerpo);
      setHecho(r);
      push({ title: 'Listo', description: 'Quedó en tus piezas.', variant: 'success' });
    } catch (e) {
      push({ title: 'No salió', description: e instanceof Error ? e.message : undefined, variant: 'error' });
    } finally {
      setHaciendo(false);
    }
  };

  const input = 'w-full rounded-xl border border-[var(--color-border)] bg-transparent p-2.5 text-sm outline-none focus:border-[var(--color-primary)]';
  const etiqueta = 'text-[0.7rem] font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]';

  return (
    <section className="space-y-4 rounded-3xl border border-[var(--color-border)] bg-[var(--color-card)] p-5 md:p-6">
      <div>
        <h3 className="text-base font-semibold">{h.nombre}</h3>
        <p className="text-sm text-[var(--color-muted-foreground)]">{h.detalle}</p>
      </div>

      {tipo === 'voz' ? (
        <div className="grid gap-3 md:grid-cols-[1fr_14rem]">
          <label className="space-y-1"><span className={etiqueta}>Guion</span><textarea rows={6} className={input} value={f.guion ?? ''} onChange={set('guion')} placeholder="Escribe lo que va a decir, como se dice en voz alta." /></label>
          <div className="space-y-3">
            <label className="block space-y-1"><span className={etiqueta}>Título</span><input className={input} value={f.titular ?? ''} onChange={set('titular')} /></label>
            <label className="block space-y-1"><span className={etiqueta}>Voz</span>
              <select className={input} value={f.voz} onChange={set('voz')}>{voces.map((v) => <option key={v.id} value={v.id}>{v.nombre} · {v.tipo}</option>)}</select>
            </label>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 md:col-span-2"><span className={etiqueta}>De qué es</span><textarea rows={2} className={input} value={f.tema ?? ''} onChange={set('tema')} placeholder="El tema, lo que quieres lograr y para quién." /></label>
          {tipo !== 'carrusel' && tipo !== 'presentacion' ? (
            <>
              <label className="space-y-1"><span className={etiqueta}>Titular (máx. 8 palabras)</span><input className={input} value={f.titular ?? ''} onChange={set('titular')} /></label>
              <label className="space-y-1"><span className={etiqueta}>Subtítulo</span><input className={input} value={f.subtitulo ?? ''} onChange={set('subtitulo')} /></label>
            </>
          ) : null}
          {tipo === 'reel' ? (
            <label className="space-y-1"><span className={etiqueta}>Puntos (uno por renglón)</span><textarea rows={3} className={input} value={f.lista ?? ''} onChange={set('lista')} /></label>
          ) : null}
          {tipo === 'ficha' || tipo === 'cartel' ? (
            <label className="space-y-1"><span className={etiqueta}>Datos (uno por renglón)</span><textarea rows={3} className={input} value={f.datos ?? ''} onChange={set('datos')} placeholder={'Desde 2.9 MDP\n85 m²\nEntrega 2027'} /></label>
          ) : null}
          {tipo === 'cartel' ? (
            <label className="space-y-1"><span className={etiqueta}>Acomodo</span>
              <select className={input} value={f.plantilla ?? ''} onChange={set('plantilla')}>
                <option value="">Cartel de evento</option><option value="dato">Dato grande</option><option value="cita">Cita</option><option value="editorial">Editorial</option>
              </select>
            </label>
          ) : null}
          {tipo === 'carrusel' || tipo === 'presentacion' ? (
            <div className="space-y-2 md:col-span-2">
              <span className={etiqueta}>{tipo === 'carrusel' ? 'Láminas' : 'Diapositivas'}</span>
              {laminas.map((l, i) => (
                <div key={i} className="grid gap-2 md:grid-cols-2">
                  <input className={input} placeholder={`${i + 1}. Titular`} value={l.titular} onChange={(e) => setLaminas((x) => x.map((y, j) => (j === i ? { ...y, titular: e.target.value } : y)))} />
                  <input className={input} placeholder="Subtítulo" value={l.subtitulo} onChange={(e) => setLaminas((x) => x.map((y, j) => (j === i ? { ...y, subtitulo: e.target.value } : y)))} />
                </div>
              ))}
              {laminas.length < 10 ? <button type="button" onClick={() => setLaminas((x) => [...x, { titular: '', subtitulo: '' }])} className="text-sm text-[var(--color-primary)]">+ Agregar</button> : null}
            </div>
          ) : null}
          <label className="space-y-1"><span className={etiqueta}>Botón</span><input className={input} value={f.cta ?? ''} onChange={set('cta')} placeholder="Agenda tu visita" /></label>
          {tipo !== 'reel' && tipo !== 'presentacion' ? (
            <label className="space-y-1"><span className={etiqueta}>Red</span>
              <select className={input} value={f.red} onChange={set('red')}>
                <option value="instagram">Instagram</option><option value="facebook">Facebook</option><option value="tiktok">TikTok</option><option value="linkedin">LinkedIn</option><option value="twitter">X</option>
              </select>
            </label>
          ) : null}
        </div>
      )}

      <div className="flex justify-end">
        <button type="button" disabled={haciendo} onClick={hacer} className="btn-brand inline-flex h-11 items-center rounded-xl px-6 text-sm font-semibold disabled:opacity-50">
          {haciendo ? 'Haciendo… (hasta un minuto)' : `Hacer ${h.nombre.toLowerCase()}`}
        </button>
      </div>

      {hecho?.piezas?.length ? (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {hecho.piezas.map((p) => (p.url ? <Medio key={p.id} url={p.url} className="w-full rounded-2xl" /> : null))}
          </div>
          {hecho.pdf ? <a href={hecho.pdf} target="_blank" rel="noreferrer" className="text-sm text-[var(--color-primary)]">Abrir el PDF</a> : null}
        </div>
      ) : null}
    </section>
  );
}
