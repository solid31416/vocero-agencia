import { sql } from "drizzle-orm";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ESPERA_MAX_MIN, ESPERA_MIN_MIN, ESPERA_POR_MARCAR_MIN } from "@/lib/por-marcar";

/**
 * Barbería — el tiempo de espera de «Por marcar», por barbería.
 *
 * Como los módulos de la agencia, la tabla NO va en `drizzle/`: se crea sola,
 * idempotente, la primera vez. Sin fila, la espera es la de siempre (15 min).
 */

export const porMarcarConfig = pgTable("agencia_por_marcar_config", {
  organizationId: text("organization_id").primaryKey(),
  esperaMin: integer("espera_min").notNull(),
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

export async function guardarEspera(organizationId: string, esperaMin: number): Promise<number> {
  await asegurarTabla();
  await getDb()
    .insert(porMarcarConfig)
    .values({ organizationId, esperaMin, updatedAt: new Date() })
    .onConflictDoUpdate({ target: porMarcarConfig.organizationId, set: { esperaMin, updatedAt: new Date() } });
  return esperaMin;
}
