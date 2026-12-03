import { sql } from "drizzle-orm";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Barbería (2026-12-03) — el monto de «Comisión por agendar», por barbería.
 *
 * Como los módulos de la agencia, la tabla NO va en `drizzle/`: se crea sola,
 * idempotente, la primera vez. Sin fila, el monto es $0 (nada que cobrar).
 */

export const comisionConfig = pgTable("agencia_comision_config", {
  organizationId: text("organization_id").primaryKey(),
  pesosPorCitaCents: integer("pesos_por_cita_cents").notNull().default(0),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

let lista: Promise<void> | null = null;

function asegurarTabla(): Promise<void> {
  lista ??= getDb()
    .execute(
      sql`CREATE TABLE IF NOT EXISTS agencia_comision_config (
        organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
        pesos_por_cita_cents integer NOT NULL DEFAULT 0,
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

/** Centavos que se cobran por cada cita que aparta Peter. Sin configurar: 0. */
export async function leerComision(organizationId: string): Promise<number> {
  await asegurarTabla();
  const [fila] = await getDb()
    .select({ c: comisionConfig.pesosPorCitaCents })
    .from(comisionConfig)
    .where(scoped(comisionConfig.organizationId, organizationId))
    .limit(1);
  return fila?.c ?? 0;
}

export async function guardarComision(organizationId: string, pesosPorCitaCents: number): Promise<number> {
  await asegurarTabla();
  await getDb()
    .insert(comisionConfig)
    .values({ organizationId, pesosPorCitaCents, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: comisionConfig.organizationId,
      set: { pesosPorCitaCents, updatedAt: new Date() },
    });
  return pesosPorCitaCents;
}
