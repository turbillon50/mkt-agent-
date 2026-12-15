/**
 * Tendencias vivas por red (México). Las refresca el estudio de la casa cada
 * lunes y jueves buscando en X e internet (incluido el Creative Center de
 * TikTok). Gossip solo las lee: así el estilo de cada red cambia cuando
 * cambia la red, sin tocar código.
 */
const FUENTE = process.env.TENDENCIAS_URL || 'https://studio-api.instancelabs.click/agencia/tendencias';

export interface Tendencia {
  red: string;
  actualizada: string;
  datos: {
    resumen?: string;
    formatos?: string[];
    ganchos?: string[];
    temas?: string[];
    hashtags?: string[];
    sonidos?: string[];
    evitar?: string[];
  };
}

export async function tendencias(): Promise<Tendencia[]> {
  try {
    const r = await fetch(FUENTE, { next: { revalidate: 3600 } });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d?.tendencias) ? d.tendencias : [];
  } catch {
    return [];
  }
}

/** Resumen corto para meterle al Asistente en sus instrucciones. */
export async function tendenciasParaIA(): Promise<string> {
  const ts = await tendencias();
  if (!ts.length) return '';
  return ts
    .map((t) => {
      const d = t.datos || {};
      return `- ${t.red}: ${d.resumen ?? ''} Formatos: ${(d.formatos ?? []).slice(0, 3).join('; ')}. Ganchos: ${(d.ganchos ?? []).slice(0, 2).join('; ')}. Hashtags: ${(d.hashtags ?? []).slice(0, 6).join(' ')}. Evitar: ${(d.evitar ?? []).slice(0, 2).join('; ')}.`;
    })
    .join('\n');
}

/** La tendencia de UNA red, en dos líneas, para el motor de piezas. */
export async function tendenciaDeLaRed(red: string): Promise<string> {
  const alias: Record<string, string> = { twitter: 'x' };
  const ts = await tendencias();
  const t = ts.find((x) => x.red === (alias[red] ?? red));
  if (!t) return '';
  const d = t.datos || {};
  return [
    `Lo que funciona ESTA SEMANA en ${t.red} (México): ${d.resumen ?? ''}`,
    d.formatos?.length ? `Formatos: ${d.formatos.slice(0, 3).join('; ')}.` : '',
    d.ganchos?.length ? `Ganchos: ${d.ganchos.slice(0, 2).join('; ')}.` : '',
    d.evitar?.length ? `Evita: ${d.evitar.slice(0, 2).join('; ')}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
