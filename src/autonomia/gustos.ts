/**
 * Lo que le GUSTA a este proyecto, medido en lo que la persona aprobó o tiró.
 *
 * No es una lección (esas solo salen de correcciones con causa, ver
 * lecciones.ts): es un conteo. Sirve para dos cosas que no necesitan modelo:
 *   · elegir plantilla: la que ya le tiraron 2+ veces sin aprobarle ninguna no
 *     se vuelve a proponer sola;
 *   · decirle al Asistente, en una línea, qué acomodos le han funcionado.
 * Son números de SUS piezas, no una interpretación.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/client';
import { creativePieces } from '../db/schema';

export interface Gusto {
  plantilla: string;
  aprobadas: number;
  descartadas: number;
  cambios: number;
}

const BIEN = ['aprobada', 'programada', 'publicada'];

export async function gustosDelProyecto(projectId: string): Promise<Gusto[]> {
  const r: any = await db
    .select({
      plantilla: sql<string>`coalesce(${creativePieces.metadata}->'capas'->>'plantilla', 'clasica')`,
      estado: creativePieces.estado,
      n: sql<number>`count(*)::int`,
    })
    .from(creativePieces)
    .where(and(eq(creativePieces.projectId, projectId), sql`${creativePieces.estado} in ('aprobada','programada','publicada','descartada','cambios')`))
    .groupBy(sql`1`, creativePieces.estado);
  const mapa = new Map<string, Gusto>();
  for (const f of r as Array<{ plantilla: string; estado: string; n: number }>) {
    const g = mapa.get(f.plantilla) ?? { plantilla: f.plantilla, aprobadas: 0, descartadas: 0, cambios: 0 };
    if (BIEN.includes(f.estado)) g.aprobadas += f.n;
    else if (f.estado === 'descartada') g.descartadas += f.n;
    else g.cambios += f.n;
    mapa.set(f.plantilla, g);
  }
  return [...mapa.values()].sort((a, b) => b.aprobadas - a.aprobadas);
}

/** Plantillas que no se proponen solas: 2+ tiradas y ninguna aprobada. */
export function plantillasVetadas(gustos: Gusto[]): Set<string> {
  return new Set(gustos.filter((g) => g.descartadas >= 2 && g.aprobadas === 0).map((g) => g.plantilla));
}

export function gustosComoTexto(gustos: Gusto[]): string {
  const con = gustos.filter((g) => g.aprobadas + g.descartadas + g.cambios > 0);
  if (!con.length) return '';
  return con
    .map((g) => `${g.plantilla}: ${g.aprobadas} aprobadas, ${g.descartadas} tiradas, ${g.cambios} con cambios`)
    .join(' · ');
}
