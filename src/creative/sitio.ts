/**
 * OJOS para Gossip: lee las páginas de la marca (sus dominios) y se queda con
 * lo que sirve para trabajar — qué venden, cómo hablan, su logo, sus colores y
 * sus fotos. Lo de texto va al Cerebro del proyecto; logo y colores van al kit
 * de marca SOLO si el kit no los tenía (no pisa lo que el cliente ya decidió).
 */
import { db } from '../db/client';
import { knowledge, type Project } from '../db/schema';
import { getBrandKit, saveBrandKit } from './brand-kit';

const UA = 'Mozilla/5.0 (compatible; GossipBot/1.0; +https://vliving.life)';

function abs(u: string | null | undefined, base: string): string | null {
  if (!u) return null;
  try {
    return new URL(u.trim(), base).toString();
  } catch {
    return null;
  }
}

function meta(html: string, nombre: string): string | null {
  const re = new RegExp(
    `<meta[^>]+(?:name|property)=["']${nombre}["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${nombre}["']`,
    'i',
  );
  const m = html.match(re);
  return (m?.[1] ?? m?.[2] ?? null)?.trim() || null;
}

function textoPlano(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/div|\/section)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function coloresDe(html: string): string[] {
  const cuenta = new Map<string, number>();
  for (const m of html.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
    const hex = `#${m[1]!.toUpperCase()}`;
    // Fuera blancos, negros y grises: no dicen nada de la marca.
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    if (max - min < 28) continue;
    cuenta.set(hex, (cuenta.get(hex) ?? 0) + 1);
  }
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h).slice(0, 4);
}

export interface LecturaDeSitio {
  url: string;
  titulo: string | null;
  descripcion: string | null;
  logo: string | null;
  imagenes: string[];
  colores: string[];
  texto: string;
}

export async function leerSitio(url: string): Promise<LecturaDeSitio> {
  const destino = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const res = await fetch(destino, { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`${destino} contestó ${res.status}.`);
  const html = (await res.text()).slice(0, 1_500_000);
  const base = res.url || destino;
  const titulo = (html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1] ?? meta(html, 'og:title'))?.trim() ?? null;
  const descripcion = meta(html, 'description') ?? meta(html, 'og:description');
  const iconos = [...html.matchAll(/<link[^>]+rel=["'][^"']*(apple-touch-icon|icon)[^"']*["'][^>]*>/gi)].map((m) => m[0]);
  const hrefIcono = iconos
    .map((t) => t.match(/href=["']([^"']+)["']/i)?.[1])
    .find((h) => h && !h.endsWith('.ico'));
  const imgLogo = html.match(/<img[^>]+(?:class|id|alt|src)=["'][^"']*logo[^"']*["'][^>]*>/i)?.[0];
  const srcLogo = imgLogo?.match(/src=["']([^"']+)["']/i)?.[1];
  const logo = abs(meta(html, 'og:logo') ?? srcLogo ?? hrefIcono ?? null, base);
  const imagenes = [
    meta(html, 'og:image'),
    ...[...html.matchAll(/<img[^>]+src=["']([^"']+\.(?:jpe?g|png|webp))["']/gi)].map((m) => m[1]),
  ]
    .map((u) => abs(u, base))
    .filter((u): u is string => !!u)
    .filter((u, i, a) => a.indexOf(u) === i)
    .slice(0, 8);
  const theme = meta(html, 'theme-color');
  const colores = [...(theme && /^#[0-9a-f]{6}$/i.test(theme) ? [theme.toUpperCase()] : []), ...coloresDe(html)]
    .filter((c, i, a) => a.indexOf(c) === i)
    .slice(0, 4);
  const dec = (t: string | null) => t?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'") ?? null;
  return { url: base, titulo: dec(titulo), descripcion: dec(descripcion), logo, imagenes, colores, texto: textoPlano(html).slice(0, 12000) };
}

/** Lee uno o varios dominios y lo deja cargado en el proyecto. */
export async function aprenderDeSitios(
  project: Project,
  urls: string[],
  quien: string | null,
): Promise<{ leidos: Array<{ url: string; titulo: string | null }>; errores: string[]; kit: string[] }> {
  const leidos: Array<{ url: string; titulo: string | null }> = [];
  const errores: string[] = [];
  const kitCambios: string[] = [];
  let primeraLectura: LecturaDeSitio | null = null;
  for (const u of urls.slice(0, 6)) {
    try {
      const l = await leerSitio(u);
      primeraLectura ??= l;
      const contenido = [
        l.titulo ? `# ${l.titulo}` : '',
        l.descripcion ?? '',
        l.texto,
        l.imagenes.length ? `\nFotos de la marca:\n${l.imagenes.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 15000);
      await db.insert(knowledge).values({
        orgId: project.orgId,
        campaignId: project.id,
        content: contenido,
        title: l.titulo ?? l.url,
        source: l.url,
      });
      leidos.push({ url: l.url, titulo: l.titulo });
    } catch (e) {
      errores.push(e instanceof Error ? e.message : `No pude leer ${u}.`);
    }
  }
  // Logo y colores solo si el kit no los tiene.
  if (primeraLectura) {
    const kit = await getBrandKit(project.orgId, project.id).catch(() => null);
    const cambio: Record<string, unknown> = {};
    if (!kit?.logoUrl && primeraLectura.logo) {
      cambio.logoUrl = primeraLectura.logo;
      kitCambios.push('logo');
    }
    if ((!kit?.paleta || kit.paleta.length === 0) && primeraLectura.colores.length) {
      const roles = ['primario', 'secundario', 'acento', 'texto'] as const;
      cambio.paleta = primeraLectura.colores.map((hex, i) => ({ rol: roles[i] ?? 'acento', hex }));
      kitCambios.push('colores');
    }
    if (Object.keys(cambio).length) {
      await saveBrandKit(project.orgId, project.id, cambio as never, quien).catch(() => undefined);
    }
  }
  return { leidos, errores, kit: kitCambios };
}
