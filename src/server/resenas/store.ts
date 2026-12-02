import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { customAlphabet } from "nanoid";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  CONFIG_POR_DEFECTO,
  configSchema,
  type ConfigResenas,
  type EnvioResenaDto,
  type ResumenResenas,
} from "@/lib/resenas";
import type { ResultadoAviso } from "@/server/barberia/avisos";

/**
 * Barbería — lo que guarda «Califícanos».
 *
 * Como los módulos de la agencia, sus tablas NO van en `drizzle/`: se crean
 * solas, idempotentes, la primera vez.
 *
 * `agencia_resena_envio` es a la vez la bitácora y el candado: una pregunta
 * por cita (UNIQUE), y ahí mismo queda la calificación que contestó.
 */

/** Intentos por pregunta: dos al día (10:00 y 17:00) dentro de los 3 días de gracia. */
export const MAX_INTENTOS = 6;
const ESPERA_MS = 6 * 60 * 60_000;

export const resenaConfig = pgTable("agencia_resena_config", {
  organizationId: text("organization_id").primaryKey(),
  config: jsonb("config").$type<ConfigResenas>().notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const resenaEnvio = pgTable("agencia_resena_envio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  bookingId: text("booking_id").notNull(),
  contactId: text("contact_id").notNull(),
  contacto: text("contacto"),
  barbero: text("barbero"),
  citaEn: timestamp("cita_en").notNull(),
  estado: text("estado", { enum: ["enviando", "enviado", "omitido", "fallido"] }).notNull(),
  detalle: text("detalle"),
  intentos: integer("intentos").notNull().default(1),
  reintentarEn: timestamp("reintentar_en"),
  enviadoEn: timestamp("enviado_en"),
  calificacion: integer("calificacion"),
  calificadaEn: timestamp("calificada_en"),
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
    CREATE TABLE IF NOT EXISTS agencia_resena_config (
      organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
      config jsonb NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS agencia_resena_envio (
      id text PRIMARY KEY,
      organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      booking_id text NOT NULL REFERENCES booking(id) ON DELETE CASCADE,
      contact_id text NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
      contacto text,
      barbero text,
      cita_en timestamp NOT NULL,
      estado text NOT NULL,
      detalle text,
      intentos integer NOT NULL DEFAULT 1,
      reintentar_en timestamp,
      enviado_en timestamp,
      calificacion integer,
      calificada_en timestamp,
      created_at timestamp NOT NULL DEFAULT now(),
      UNIQUE (organization_id, booking_id)
    )`);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS agencia_resena_envio_contacto_idx ON agencia_resena_envio (organization_id, contact_id, created_at)`
  );
}

export async function leerConfig(organizationId: string): Promise<ConfigResenas> {
  await asegurarTablas();
  const [fila] = await getDb()
    .select()
    .from(resenaConfig)
    .where(scoped(resenaConfig.organizationId, organizationId))
    .limit(1);
  if (!fila) return CONFIG_POR_DEFECTO;
  const r = configSchema.safeParse(fila.config);
  return r.success ? r.data : { ...CONFIG_POR_DEFECTO, activo: false };
}

export async function guardarConfig(organizationId: string, c: ConfigResenas): Promise<ConfigResenas> {
  await asegurarTablas();
  await getDb()
    .insert(resenaConfig)
    .values({ organizationId, config: c, updatedAt: new Date() })
    .onConflictDoUpdate({ target: resenaConfig.organizationId, set: { config: c, updatedAt: new Date() } });
  return c;
}

/** Las barberías con «Califícanos» encendido. */
export async function configsActivas(): Promise<{ organizationId: string; config: ConfigResenas }[]> {
  await asegurarTablas();
  const filas = await getDb().select().from(resenaConfig);
  return filas.flatMap((f) => {
    const r = configSchema.safeParse(f.config);
    return r.success && r.data.activo ? [{ organizationId: f.organizationId, config: r.data }] : [];
  });
}

/** La última vez que se le preguntó a este cliente (cualquier cita), si se le preguntó. */
export async function ultimaPregunta(organizationId: string, contactId: string): Promise<Date | null> {
  await asegurarTablas();
  const [fila] = await getDb()
    .select({ en: resenaEnvio.enviadoEn })
    .from(resenaEnvio)
    .where(
      scoped(
        resenaEnvio.organizationId,
        organizationId,
        and(eq(resenaEnvio.contactId, contactId), isNotNull(resenaEnvio.enviadoEn))
      )
    )
    .orderBy(desc(resenaEnvio.enviadoEn))
    .limit(1);
  return fila?.en ?? null;
}

/**
 * Aparta la pregunta de esa cita. Devuelve el id si este proceso la ganó, o
 * null si ya existía (mandada o en curso): así nunca sale dos veces. La que no
 * salió y ya toca reintentar se vuelve a apartar, en un solo UPDATE.
 */
export async function apartarEnvio(
  input: {
    organizationId: string;
    bookingId: string;
    contactId: string;
    citaEn: Date;
    contacto: string;
    barbero: string | null;
  },
  ahora: Date
): Promise<string | null> {
  await asegurarTablas();
  const db = getDb();
  const [nuevo] = await db
    .insert(resenaEnvio)
    .values({ id: `rsn_${nano()}`, ...input, estado: "enviando" })
    .onConflictDoNothing()
    .returning({ id: resenaEnvio.id });
  if (nuevo) return nuevo.id;

  const [otraVez] = await db
    .update(resenaEnvio)
    .set({ estado: "enviando", intentos: sql`${resenaEnvio.intentos} + 1`, reintentarEn: null })
    .where(
      scoped(
        resenaEnvio.organizationId,
        input.organizationId,
        and(
          eq(resenaEnvio.bookingId, input.bookingId),
          inArray(resenaEnvio.estado, ["omitido", "fallido"]),
          lt(resenaEnvio.intentos, MAX_INTENTOS),
          lte(resenaEnvio.reintentarEn, ahora)
        )
      )
    )
    .returning({ id: resenaEnvio.id });
  return otraVez?.id ?? null;
}

export async function cerrarEnvio(id: string, r: ResultadoAviso, ahora: Date): Promise<void> {
  await getDb()
    .update(resenaEnvio)
    .set({
      estado: r.estado,
      detalle: r.detalle?.slice(0, 300) ?? null,
      reintentarEn: r.reintentar ? new Date(ahora.getTime() + ESPERA_MS) : null,
      ...(r.estado === "enviado" ? { enviadoEn: ahora } : {}),
    })
    .where(eq(resenaEnvio.id, id));
}

export type EnvioPendiente = typeof resenaEnvio.$inferSelect;

/** La pregunta por id (la fila de la lista que tocó el cliente). */
export async function envioPorId(organizationId: string, id: string): Promise<EnvioPendiente | null> {
  await asegurarTablas();
  const [fila] = await getDb()
    .select()
    .from(resenaEnvio)
    .where(scoped(resenaEnvio.organizationId, organizationId, eq(resenaEnvio.id, id)))
    .limit(1);
  return fila ?? null;
}

/** La pregunta que este contacto tiene sin contestar (mandada hace menos de `dias`). */
export async function pendienteDelContacto(
  organizationId: string,
  waIdentity: string,
  desde: Date
): Promise<EnvioPendiente | null> {
  await asegurarTablas();
  const [fila] = await getDb()
    .select({ envio: resenaEnvio })
    .from(resenaEnvio)
    .innerJoin(
      schema.contact,
      and(eq(schema.contact.id, resenaEnvio.contactId), eq(schema.contact.organizationId, resenaEnvio.organizationId))
    )
    .where(
      scoped(
        resenaEnvio.organizationId,
        organizationId,
        eq(schema.contact.waIdentity, waIdentity),
        eq(resenaEnvio.estado, "enviado"),
        isNull(resenaEnvio.calificacion),
        gte(resenaEnvio.enviadoEn, desde)
      )
    )
    .orderBy(desc(resenaEnvio.enviadoEn))
    .limit(1);
  return fila?.envio ?? null;
}

/** Anota la calificación, solo la primera vez. Devuelve true si este mensaje la anotó. */
export async function anotarCalificacion(
  organizationId: string,
  id: string,
  calificacion: number,
  ahora: Date
): Promise<boolean> {
  const filas = await getDb()
    .update(resenaEnvio)
    .set({ calificacion, calificadaEn: ahora })
    .where(scoped(resenaEnvio.organizationId, organizationId, and(eq(resenaEnvio.id, id), isNull(resenaEnvio.calificacion))))
    .returning({ id: resenaEnvio.id });
  return filas.length > 0;
}

export async function ultimosEnvios(organizationId: string, limite = 15): Promise<EnvioResenaDto[]> {
  await asegurarTablas();
  const filas = await getDb()
    .select()
    .from(resenaEnvio)
    .where(scoped(resenaEnvio.organizationId, organizationId))
    .orderBy(desc(resenaEnvio.createdAt))
    .limit(limite);
  return filas.map((f) => ({
    id: f.id,
    contacto: f.contacto ?? "",
    cita: f.citaEn.toISOString(),
    estado: f.estado,
    detalle: f.detalle,
    calificacion: f.calificacion,
    creadoEn: f.createdAt.toISOString(),
  }));
}

/** Lo de los últimos 90 días, para la tarjeta. */
export async function resumen(organizationId: string, ahora = new Date()): Promise<ResumenResenas> {
  await asegurarTablas();
  const desde = new Date(ahora.getTime() - 90 * 86_400_000);
  const [r] = await getDb()
    .select({
      preguntadas: sql<number>`count(*) filter (where ${resenaEnvio.estado} = 'enviado')`,
      contestadas: sql<number>`count(${resenaEnvio.calificacion})`,
      promedio: sql<number | null>`avg(${resenaEnvio.calificacion})`,
      bajas: sql<number>`count(*) filter (where ${resenaEnvio.calificacion} <= 2)`,
    })
    .from(resenaEnvio)
    .where(scoped(resenaEnvio.organizationId, organizationId, gte(resenaEnvio.createdAt, desde)));
  const promedio = r?.promedio == null ? null : Math.round(Number(r.promedio) * 10) / 10;
  return {
    preguntadas: Number(r?.preguntadas ?? 0),
    contestadas: Number(r?.contestadas ?? 0),
    promedio,
    bajas: Number(r?.bajas ?? 0),
  };
}
