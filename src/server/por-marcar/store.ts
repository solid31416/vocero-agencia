import { sql } from "drizzle-orm";
import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  ESPERA_MAX_MIN,
  ESPERA_MIN_MIN,
  ESPERA_POR_MARCAR_MIN,
  MARCAR_SOLA_POR_DEFECTO,
} from "@/lib/por-marcar";

/**
 * Barbería — el tiempo de espera de «Por marcar», por barbería.
 *
 * Como los módulos de la agencia, la tabla NO va en `drizzle/`: se crea sola,
 * idempotente, la primera vez. Sin fila, la espera es la de siempre (15 min).
 */

export const porMarcarConfig = pgTable("agencia_por_marcar_config", {
  organizationId: text("organization_id").primaryKey(),
  esperaMin: integer("espera_min").notNull(),
  /** 2026-12-03 — Al terminar el día, lo que nadie marcó queda como «Asistió». */
  marcarSola: boolean("marcar_sola").notNull().default(MARCAR_SOLA_POR_DEFECTO),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

let lista: Promise<void> | null = null;

function asegurarTabla(): Promise<void> {
  lista ??= getDb()
    .execute(
      sql`CREATE TABLE IF NOT EXISTS agencia_por_marcar_config (
        organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
        espera_min integer NOT NULL,
        updated_at timestamp NOT NULL DEFAULT now()
      )`
    )
    .then(() =>
      getDb().execute(
        sql`ALTER TABLE agencia_por_marcar_config ADD COLUMN IF NOT EXISTS marcar_sola boolean NOT NULL DEFAULT true`
      )
    )
    .then(() => undefined)
    .catch((err) => {
      lista = null;
      throw err;
    });
  return lista;
}

/** Los minutos de espera de esta barbería; ante cualquier falla, los de siempre. */
export async function leerEspera(organizationId: string): Promise<number> {
  try {
    await asegurarTabla();
    const [fila] = await getDb()
      .select({ esperaMin: porMarcarConfig.esperaMin })
      .from(porMarcarConfig)
      .where(scoped(porMarcarConfig.organizationId, organizationId))
      .limit(1);
    const n = fila?.esperaMin;
    return typeof n === "number" && n >= ESPERA_MIN_MIN && n <= ESPERA_MAX_MIN ? n : ESPERA_POR_MARCAR_MIN;
  } catch (err) {
    console.error("[por-marcar] no se pudo leer la espera:", err);
    return ESPERA_POR_MARCAR_MIN;
  }
}

/** ¿Esta barbería marca «Asistió» sola al terminar el día? Ante una falla, no (no se toca nada). */
export async function leerMarcarSola(organizationId: string): Promise<boolean> {
  try {
    await asegurarTabla();
    const [fila] = await getDb()
      .select({ marcarSola: porMarcarConfig.marcarSola })
      .from(porMarcarConfig)
      .where(scoped(porMarcarConfig.organizationId, organizationId))
      .limit(1);
    return fila ? fila.marcarSola : MARCAR_SOLA_POR_DEFECTO;
  } catch (err) {
    console.error("[por-marcar] no se pudo leer «marcar sola»:", err);
    return false;
  }
}

export async function guardarMarcarSola(organizationId: string, marcarSola: boolean): Promise<boolean> {
  await asegurarTabla();
  const esperaMin = await leerEspera(organizationId);
  await getDb()
    .insert(porMarcarConfig)
    .values({ organizationId, esperaMin, marcarSola, updatedAt: new Date() })
    .onConflictDoUpdate({ target: porMarcarConfig.organizationId, set: { marcarSola, updatedAt: new Date() } });
  return marcarSola;
}

export async function guardarEspera(organizationId: string, esperaMin: number): Promise<number> {
  await asegurarTabla();
  await getDb()
    .insert(porMarcarConfig)
    .values({ organizationId, esperaMin, updatedAt: new Date() })
    .onConflictDoUpdate({ target: porMarcarConfig.organizationId, set: { esperaMin, updatedAt: new Date() } });
  return esperaMin;
}
