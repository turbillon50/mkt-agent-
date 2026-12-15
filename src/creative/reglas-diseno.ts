import type { MedidasDePieza, TextosDePieza } from './compose';

/**
 * REGLAS DE DISEÑO MEDIBLES (Luis, 15-dic: "que aprenda a diseñar para cada
 * red, que obedezca reglas"). Sacadas de la biblioteca drenada a la Suite
 * (WCAG vía modern-web-guidance, Bringhurst vía webtypography, marketingskills
 * de ad-creative/social) y de las reglas de la casa. Cada pieza se mide al
 * componerse; lo que no cumple se corrige solo o se avisa.
 */
export interface Calificacion {
  cumple: boolean;
  puntos: number;
  fallas: string[];
  aciertos: string[];
}

export function calificar(m: MedidasDePieza, textos: TextosDePieza, tipo?: string | null): Calificacion {
  const fallas: string[] = [];
  const aciertos: string[] = [];
  const titular = (textos.titular ?? '').trim();
  const palabras = titular ? titular.split(/\s+/).length : 0;

  if (m.contraste !== undefined) {
    if (m.contraste >= (m.contrasteMinimo ?? 4.5)) aciertos.push(`contraste ${m.contraste}:1`);
    else fallas.push(`contraste ${m.contraste}:1 (mínimo ${m.contrasteMinimo ?? 4.5}:1)`);
  }
  if (palabras > 8) fallas.push(`titular de ${palabras} palabras (máx 8: se lee en 2 segundos)`);
  else if (palabras) aciertos.push(`titular de ${palabras} palabras`);
  if ((m.renglonesTitular ?? 0) > 3) fallas.push(`titular en ${m.renglonesTitular} renglones (máx 3)`);
  if (m.tamTitularPct !== undefined && titular) {
    if (m.tamTitularPct < 4.2) fallas.push(`titular chico (${m.tamTitularPct}% del lado corto; mínimo 4.2%)`);
    else aciertos.push('titular legible en celular');
  }
  if (m.tamSubPct !== undefined && textos.subtitulo && m.tamSubPct < 2.8) fallas.push(`subtítulo chico (${m.tamSubPct}%)`);
  const topeCobertura = tipo === 'anuncio' ? 25 : 35;
  if (m.coberturaTexto !== undefined) {
    if (m.coberturaTexto > topeCobertura) fallas.push(`el texto cubre ${m.coberturaTexto}% de la pieza (máx ${topeCobertura}%)`);
    else aciertos.push(`texto en ${m.coberturaTexto}% de la pieza`);
  }
  if (m.logoAnchoPct !== undefined) {
    if (m.logoAnchoPct < 6 || m.logoAnchoPct > 13) fallas.push(`logo al ${m.logoAnchoPct}% del ancho (regla: 8–12%)`);
    else aciertos.push('logo en tamaño de la casa');
  }
  const total = fallas.length + aciertos.length || 1;
  return { cumple: fallas.length === 0, puntos: Math.round((aciertos.length / total) * 100), fallas, aciertos };
}

/** Si el titular es demasiado largo, lo recorta a lo esencial (máx 8 palabras). */
export function titularQueCumple(titular: string | null | undefined): string | null {
  if (!titular) return null;
  const p = titular.trim().split(/\s+/);
  if (p.length <= 8) return titular.trim();
  return p.slice(0, 8).join(' ').replace(/[,;:.\-–—]+$/, '');
}
