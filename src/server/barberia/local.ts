import { sql } from "drizzle-orm";
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { DATOS_LOCAL_VACIOS, datosLocalSchema, type DatosLocal } from "@/lib/datos-local";

/**
 * Barbería — dónde se guardan los datos del local. Como los demás módulos, su
 * tabla NO va en `drizzle/`: se crea sola, idempotente, la primera vez. No va
 * en `organization.metadata` porque esa se lee en cada página y la marca y la
 * apariencia la reescriben completa.
 */
export const datosLocal = pgTable("agencia_datos_local", {
  organizationId: text("organization_id").primaryKey(),
  datos: jsonb("datos").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

let lista: Promise<void> | null = null;

function asegurarTabla(): Promise<void> {
  lista ??= crear().catch((err) => {
    lista = null;
    throw err;
  });
  return lista;
}

async function crear(): Promise<void> {
  await getDb().execute(sql`
    CREATE TABLE IF NOT EXISTS agencia_datos_local (
      organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
      datos jsonb NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
}

export async function leerDatosLocal(organizationId: string): Promise<DatosLocal> {
  await asegurarTabla();
  const [fila] = await getDb()
    .select({ datos: datosLocal.datos })
    .from(datosLocal)
    .where(scoped(datosLocal.organizationId, organizationId))
    .limit(1);
  if (!fila) return DATOS_LOCAL_VACIOS;
  // Lo guardado por una versión anterior puede no traer un campo nuevo.
  const r = datosLocalSchema.safeParse({ ...DATOS_LOCAL_VACIOS, ...(fila.datos as object) });
  return r.success ? r.data : DATOS_LOCAL_VACIOS;
}

export async function guardarDatosLocal(organizationId: string, datos: DatosLocal): Promise<DatosLocal> {
  await asegurarTabla();
  const updatedAt = new Date();
  await getDb()
    .insert(datosLocal)
    .values({ organizationId, datos, updatedAt })
    .onConflictDoUpdate({ target: datosLocal.organizationId, set: { datos, updatedAt } });
  return datos;
}
