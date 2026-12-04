import { sql } from "drizzle-orm";
import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Barbería (2026-12-03) — el monto de «Comisión por agendar», por barbería.
 *
 * Como los módulos de la agencia, la tabla NO va en `drizzle/`: se crea sola,
 * idempotente, la primera vez. Sin fila, el monto es $0 (nada que cobrar) y
 * el dueño de la barbería no la ve.
 *
 * 2026-12-04 — `visible_admin`: el power user decide si el dueño (admin) ve
 * la pantalla y baja el PDF. Apagado por defecto.
 */

export const comisionConfig = pgTable("agencia_comision_config", {
  organizationId: text("organization_id").primaryKey(),
  pesosPorCitaCents: integer("pesos_por_cita_cents").notNull().default(0),
  visibleAdmin: boolean("visible_admin").notNull().default(false),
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
    .then(() =>
      getDb().execute(
        sql`ALTER TABLE agencia_comision_config ADD COLUMN IF NOT EXISTS visible_admin boolean NOT NULL DEFAULT false`
      )
    )
    .then(() => undefined)
    .catch((err) => {
      lista = null;
      throw err;
    });
  return lista;
}

export type ConfigComision = { pesosPorCitaCents: number; visibleAdmin: boolean };

/** El monto por cita y si el dueño la ve. Sin configurar: $0 y oculta. */
export async function leerComision(organizationId: string): Promise<ConfigComision> {
  await asegurarTabla();
  const [fila] = await getDb()
    .select({ pesosPorCitaCents: comisionConfig.pesosPorCitaCents, visibleAdmin: comisionConfig.visibleAdmin })
    .from(comisionConfig)
    .where(scoped(comisionConfig.organizationId, organizationId))
    .limit(1);
  return fila ?? { pesosPorCitaCents: 0, visibleAdmin: false };
}

/** ¿El dueño de la barbería ve la comisión? Ante una falla, no. */
export async function leerVisibleAdmin(organizationId: string): Promise<boolean> {
  try {
    return (await leerComision(organizationId)).visibleAdmin;
  } catch (err) {
    console.error("[comision] no se pudo leer si el dueño la ve:", err);
    return false;
  }
}

/** Cambia lo que venga (monto, visibilidad o los dos) y deja lo demás como estaba. */
export async function guardarComision(
  organizationId: string,
  cambio: Partial<ConfigComision>
): Promise<ConfigComision> {
  const nueva = { ...(await leerComision(organizationId)), ...cambio };
  await getDb()
    .insert(comisionConfig)
    .values({ organizationId, ...nueva, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: comisionConfig.organizationId,
      set: { ...nueva, updatedAt: new Date() },
    });
  return nueva;
}
