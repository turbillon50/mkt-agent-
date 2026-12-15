import { Card, CardContent } from '@/components/ui/card';
import { tendencias } from '@/src/creative/tendencias';

const NOMBRE: Record<string, string> = {
  tiktok: 'TikTok', instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube Shorts',
  x: 'X', linkedin: 'LinkedIn', threads: 'Threads',
};

const HOY = [
  ['Imagen y post', 'Piezas para cada red con tu marca, en la medida exacta de cada una.'],
  ['Carrusel', 'Láminas listas para Instagram, Facebook y LinkedIn.'],
  ['Cartel y anuncio', 'Titular, logo y botón, para pauta o para imprimir.'],
  ['Video corto', 'Reels, TikTok y Shorts animados.'],
  ['Voz', 'Locución en español de México con voces naturales.'],
  ['Campaña completa', 'Guion, tomas, voz y música: de la idea a cada red.'],
];
const PRONTO = [
  ['Tu avatar', 'Videos donde hablas tú, sin grabarte.'],
  ['3D de producto', 'Tu producto girando, en 3D.'],
  ['Escenas cinematográficas', 'Ambientes y recorridos para anuncios.'],
  ['Música original', 'Jingles y pistas propias.'],
];

function dia(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  } catch {
    return '';
  }
}

/** Lo que está funcionando esta semana en cada red y lo que el estudio sabe hacer. */
export async function TendenciasYCapacidades() {
  const ts = await tendencias();
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--color-muted-foreground)]">Lo que funciona esta semana</h2>
        {ts.length === 0 ? (
          <Card>
            <CardContent className="py-6 text-sm text-[var(--color-muted-foreground)]">
              Todavía no hay tendencias cargadas.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {ts.map((t) => (
              <Card key={t.red}>
                <CardContent className="space-y-2 p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-semibold">{NOMBRE[t.red] ?? t.red}</h3>
                    <span className="text-[11px] text-[var(--color-muted-foreground)]">{dia(t.actualizada)}</span>
                  </div>
                  <p className="text-sm text-[var(--color-muted-foreground)]">{t.datos.resumen}</p>
                  <details className="text-sm">
                    <summary className="cursor-pointer font-medium text-[var(--color-primary)]">Ver formatos, ganchos y hashtags</summary>
                    <div className="mt-2 space-y-2">
                      {(
                        [
                          ['Formatos', t.datos.formatos],
                          ['Cómo abrir', t.datos.ganchos],
                          ['Temas del momento', t.datos.temas],
                          ['Sonidos', t.datos.sonidos],
                          ['Evitar', t.datos.evitar],
                        ] as const
                      ).map(([titulo, xs]) =>
                        xs && xs.length ? (
                          <div key={titulo}>
                            <p className="text-xs font-semibold">{titulo}</p>
                            <ul className="ml-4 list-disc text-[var(--color-muted-foreground)]">
                              {xs.map((x) => (
                                <li key={x}>{x}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null,
                      )}
                      {t.datos.hashtags?.length ? (
                        <p className="text-[var(--color-primary)]">
                          {t.datos.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join('  ')}
                        </p>
                      ) : null}
                    </div>
                  </details>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        <p className="text-xs text-[var(--color-muted-foreground)]">
          Se actualiza solo cada lunes y jueves. El Asistente lo usa al armar tus publicaciones.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--color-muted-foreground)]">Lo que el estudio te hace hoy</h2>
        <p className="text-sm text-[var(--color-muted-foreground)]">
          Úsalo para publicar o solo para tenerlo. Pídeselo al Asistente o ve a Piezas.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {HOY.map(([t, d]) => (
            <Card key={t}>
              <CardContent className="space-y-1 p-4">
                <h3 className="font-semibold">{t}</h3>
                <p className="text-sm text-[var(--color-muted-foreground)]">{d}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--color-muted-foreground)]">Muy pronto</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PRONTO.map(([t, d]) => (
            <Card key={t} className="opacity-70">
              <CardContent className="space-y-1 p-4">
                <h3 className="font-semibold">{t}</h3>
                <p className="text-sm text-[var(--color-muted-foreground)]">{d}</p>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted-foreground)]">Próximamente</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
