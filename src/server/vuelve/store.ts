import { desc, eq, sql } from "drizzle-orm";
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { customAlphabet } from "nanoid";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  CONFIG_POR_DEFECTO,
  configSchema,
  type ConfigVuelve,
  type EnvioVuelveDto,
} from "@/lib/vuelve";

/**
 * Barbería — lo que guarda «Vuelve por tu corte».
 *
 * Como los módulos de la agencia, sus tablas NO van en `drizzle/`: se crean
 * solas, idempotentes, la primera vez.
 *
 * `agencia_vuelve_envio` es a la vez la bitácora y el candado: un aviso es
 * (cliente, su último corte) y el UNIQUE impide mandarlo dos veces. Si se
 * vuelve a cortar, el corte es otro y el aviso se rearma.
 */

export const vuelveConfig = pgTable("agencia_vuelve_config", {
  organizationId: text("organization_id").primaryKey(),
  config: jsonb("config").$type<ConfigVuelve>().notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const vuelveEnvio = pgTable("agencia_vuelve_envio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  contactId: text("contact_id").notNull(),
  corteEn: timestamp("corte_en").notNull(),
  estado: text("estado", { enum: ["enviando", "enviado", "omitido", "fallido"] }).notNull(),
  detalle: text("detalle"),
  contacto: text("contacto"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

const nano = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 20);

let listas: Promise<void> | null = null;

export function asegurarTablas(): Promise<void> {
  listas ??= crear().catch((err) => {
    listas = null;
    throw err;
  });
  return listas;
}

async function crear(): Promise<void> {
  const db = getDb();
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS agencia_vuelve_config (
      organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
      config jsonb NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS agencia_vuelve_envio (
      id text PRIMARY KEY,
      organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      contact_id text NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
      corte_en timestamp NOT NULL,
      estado text NOT NULL,
      detalle text,
      contacto text,
      created_at timestamp NOT NULL DEFAULT now(),
      UNIQUE (organization_id, contact_id, corte_en)
    )`);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS agencia_vuelve_envio_org_idx ON agencia_vuelve_envio (organization_id, created_at)`
  );
}

export async function leerConfig(organizationId: string): Promise<ConfigVuelve> {
  await asegurarTablas();
  const [fila] = await getDb()
    .select()
    .from(vuelveConfig)
    .where(scoped(vuelveConfig.organizationId, organizationId))
    .limit(1);
  if (!fila) return CONFIG_POR_DEFECTO;
  const r = configSchema.safeParse(fila.config);
  return r.success ? r.data : CONFIG_POR_DEFECTO;
}

export async function guardarConfig(organizationId: string, c: ConfigVuelve): Promise<ConfigVuelve> {
  await asegurarTablas();
  await getDb()
    .insert(vuelveConfig)
    .values({ organizationId, config: c, updatedAt: new Date() })
    .onConflictDoUpdate({ target: vuelveConfig.organizationId, set: { config: c, updatedAt: new Date() } });
  return c;
}

/** Las barberías con «Vuelve por tu corte» encendido. */
export async function configsActivas(): Promise<{ organizationId: string; config: ConfigVuelve }[]> {
  await asegurarTablas();
  const filas = await getDb().select().from(vuelveConfig);
  return filas.flatMap((f) => {
    const r = configSchema.safeParse(f.config);
    return r.success && r.data.activo ? [{ organizationId: f.organizationId, config: r.data }] : [];
  });
}

/**
 * Aparta el aviso de (cliente, corte). Devuelve el id si este proceso lo ganó,
 * o null si ya existía (mandado, omitido o en curso): así nunca sale dos veces.
 */
export async function apartarEnvio(input: {
  organizationId: string;
  contactId: string;
  corteEn: Date;
  contacto: string;
}): Promise<string | null> {
  await asegurarTablas();
  const id = `vlv_${nano()}`;
  const filas = await getDb()
    .insert(vuelveEnvio)
    .values({ id, ...input, estado: "enviando" })
    .onConflictDoNothing()
    .returning({ id: vuelveEnvio.id });
  return filas[0]?.id ?? null;
}

export async function cerrarEnvio(
  id: string,
  estado: "enviado" | "omitido" | "fallido",
  detalle: string | null
): Promise<void> {
  await getDb()
    .update(vuelveEnvio)
    .set({ estado, detalle: detalle?.slice(0, 300) ?? null })
    .where(eq(vuelveEnvio.id, id));
}

export async function ultimosEnvios(organizationId: string, limite = 15): Promise<EnvioVuelveDto[]> {
  await asegurarTablas();
  const filas = await getDb()
    .select()
    .from(vuelveEnvio)
    .where(scoped(vuelveEnvio.organizationId, organizationId))
    .orderBy(desc(vuelveEnvio.createdAt))
    .limit(limite);
  return filas.map((f) => ({
    id: f.id,
    contacto: f.contacto ?? "",
    corte: f.corteEn.toISOString(),
    estado: f.estado,
    detalle: f.detalle,
    creadoEn: f.createdAt.toISOString(),
  }));
}
