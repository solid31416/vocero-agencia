import { asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { customAlphabet } from "nanoid";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  CONFIG_POR_DEFECTO,
  configSchema,
  type CobroDto,
  type CobroInput,
  type ConfigCaja,
  type Metodo,
  type PorCobrarDto,
} from "@/lib/caja";

/**
 * Barbería — lo que guarda la Caja.
 *
 * Como los módulos de la agencia, sus tablas NO van en `drizzle/`: se crean
 * solas, idempotentes, la primera vez. `booking_id` es UNIQUE: una cita se
 * cobra una sola vez, aunque dos personas le den «Cobrar» al mismo tiempo.
 */

export const cajaConfig = pgTable("agencia_caja_config", {
  organizationId: text("organization_id").primaryKey(),
  config: jsonb("config").$type<ConfigCaja>().notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const cajaCobro = pgTable("agencia_caja_cobro", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  bookingId: text("booking_id"),
  barberoId: text("barbero_id"),
  servicioId: text("servicio_id"),
  concepto: text("concepto").notNull(),
  contacto: text("contacto"),
  montoCents: integer("monto_cents").notNull(),
  propinaCents: integer("propina_cents").notNull(),
  metodo: text("metodo").$type<Metodo>().notNull(),
  cobradoEn: timestamp("cobrado_en").notNull(),
  createdBy: text("created_by"),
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
    CREATE TABLE IF NOT EXISTS agencia_caja_config (
      organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
      config jsonb NOT NULL,
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS agencia_caja_cobro (
      id text PRIMARY KEY,
      organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      booking_id text UNIQUE REFERENCES booking(id) ON DELETE SET NULL,
      barbero_id text REFERENCES barbero(id) ON DELETE SET NULL,
      servicio_id text REFERENCES servicio(id) ON DELETE SET NULL,
      concepto text NOT NULL,
      contacto text,
      monto_cents integer NOT NULL,
      propina_cents integer NOT NULL DEFAULT 0,
      metodo text NOT NULL,
      cobrado_en timestamp NOT NULL,
      created_by text,
      created_at timestamp NOT NULL DEFAULT now()
    )`);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS agencia_caja_cobro_org_idx ON agencia_caja_cobro (organization_id, cobrado_en)`
  );
}

export async function leerConfig(organizationId: string): Promise<ConfigCaja> {
  await asegurarTablas();
  const [fila] = await getDb()
    .select()
    .from(cajaConfig)
    .where(scoped(cajaConfig.organizationId, organizationId))
    .limit(1);
  if (!fila) return CONFIG_POR_DEFECTO;
  const r = configSchema.safeParse(fila.config);
  return r.success ? r.data : CONFIG_POR_DEFECTO;
}

export async function guardarConfig(organizationId: string, c: ConfigCaja): Promise<ConfigCaja> {
  await asegurarTablas();
  await getDb()
    .insert(cajaConfig)
    .values({ organizationId, config: c, updatedAt: new Date() })
    .onConflictDoUpdate({ target: cajaConfig.organizationId, set: { config: c, updatedAt: new Date() } });
  return c;
}

export class CajaError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "CajaError";
  }
}

/**
 * Registra un cobro. Con cita: toma de ella el barbero, el servicio y el
 * cliente (si no se mandaron) y la deja «realizada». Una cita se cobra una vez.
 */
export async function crearCobro(
  organizationId: string,
  input: CobroInput,
  userId: string | null,
  ahora = new Date()
): Promise<CobroDto> {
  await asegurarTablas();
  const db = getDb();
  let { barberoId, servicioId } = input;
  let contacto: string | null = null;

  if (input.bookingId) {
    const [cita] = await db
      .select({ booking: schema.booking, contacto: schema.contact.name })
      .from(schema.booking)
      .leftJoin(schema.contact, eq(schema.booking.contactId, schema.contact.id))
      .where(scoped(schema.booking.organizationId, organizationId, eq(schema.booking.id, input.bookingId)))
      .limit(1);
    if (!cita || cita.booking.kind !== "session") throw new CajaError(404, "not_found", "Cita no encontrada");
    if (cita.booking.status === "cancelada") {
      throw new CajaError(409, "cancelada", "Esa cita está cancelada");
    }
    barberoId ??= cita.booking.barberoId;
    servicioId ??= cita.booking.servicioId;
    contacto = cita.contacto;
  }

  // Barbero y servicio, solo si son de este negocio.
  if (barberoId) {
    const [b] = await db
      .select({ id: schema.barbero.id })
      .from(schema.barbero)
      .where(scoped(schema.barbero.organizationId, organizationId, eq(schema.barbero.id, barberoId)))
      .limit(1);
    if (!b) throw new CajaError(422, "barbero_invalido", "Ese barbero no existe");
  }
  let nombreServicio: string | null = null;
  if (servicioId) {
    const [s] = await db
      .select({ name: schema.servicio.name })
      .from(schema.servicio)
      .where(scoped(schema.servicio.organizationId, organizationId, eq(schema.servicio.id, servicioId)))
      .limit(1);
    if (!s) throw new CajaError(422, "servicio_invalido", "Ese servicio no existe");
    nombreServicio = s.name;
  }

  const concepto = input.concepto || nombreServicio || (input.bookingId ? "Cita" : "Venta");
  const id = `cob_${nano()}`;
  const filas = await db
    .insert(cajaCobro)
    .values({
      id,
      organizationId,
      bookingId: input.bookingId,
      barberoId,
      servicioId,
      concepto,
      contacto,
      montoCents: input.montoCents,
      propinaCents: input.propinaCents,
      metodo: input.metodo,
      cobradoEn: ahora,
      createdBy: userId,
    })
    .onConflictDoNothing()
    .returning({ id: cajaCobro.id });
  if (!filas[0]) throw new CajaError(409, "ya_cobrada", "Esa cita ya está cobrada");

  if (input.bookingId) {
    await db
      .update(schema.booking)
      .set({ status: "realizada", updatedAt: ahora })
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          eq(schema.booking.id, input.bookingId),
          inArray(schema.booking.status, ["agendada", "no_show"])
        )
      );
  }
  const [dto] = await cobrosEntre(organizationId, ahora, new Date(ahora.getTime() + 1), id);
  return dto!;
}

export async function borrarCobro(organizationId: string, id: string): Promise<boolean> {
  await asegurarTablas();
  const filas = await getDb()
    .delete(cajaCobro)
    .where(scoped(cajaCobro.organizationId, organizationId, eq(cajaCobro.id, id)))
    .returning({ id: cajaCobro.id });
  return filas.length > 0;
}

/** Los cobros de [desde, hasta), más recientes primero. */
export async function cobrosEntre(
  organizationId: string,
  desde: Date,
  hasta: Date,
  soloId?: string
): Promise<CobroDto[]> {
  await asegurarTablas();
  const filas = await getDb()
    .select({
      c: cajaCobro,
      barbero: schema.barbero.name,
      servicio: schema.servicio.name,
    })
    .from(cajaCobro)
    .leftJoin(schema.barbero, eq(cajaCobro.barberoId, schema.barbero.id))
    .leftJoin(schema.servicio, eq(cajaCobro.servicioId, schema.servicio.id))
    .where(
      soloId
        ? scoped(cajaCobro.organizationId, organizationId, eq(cajaCobro.id, soloId))
        : scoped(cajaCobro.organizationId, organizationId, gte(cajaCobro.cobradoEn, desde), lt(cajaCobro.cobradoEn, hasta))
    )
    .orderBy(desc(cajaCobro.cobradoEn));
  return filas.map(({ c, barbero, servicio }) => ({
    id: c.id,
    bookingId: c.bookingId,
    barberoId: c.barberoId,
    barbero,
    servicio,
    concepto: c.concepto,
    contacto: c.contacto,
    montoCents: c.montoCents,
    propinaCents: c.propinaCents,
    metodo: c.metodo,
    cobradoEn: c.cobradoEn.toISOString(),
  }));
}

/** Las citas de [desde, hasta) que aún no se cobran (ni canceladas ni de prueba). */
export async function porCobrar(organizationId: string, desde: Date, hasta: Date): Promise<PorCobrarDto[]> {
  await asegurarTablas();
  const filas = await getDb()
    .select({
      booking: schema.booking,
      contacto: schema.contact.name,
      barbero: schema.barbero.name,
      servicio: schema.servicio.name,
      precio: schema.servicio.priceCents,
    })
    .from(schema.booking)
    .leftJoin(schema.contact, eq(schema.booking.contactId, schema.contact.id))
    .leftJoin(schema.barbero, eq(schema.booking.barberoId, schema.barbero.id))
    .leftJoin(schema.servicio, eq(schema.booking.servicioId, schema.servicio.id))
    .leftJoin(cajaCobro, eq(cajaCobro.bookingId, schema.booking.id))
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.kind, "session"),
        inArray(schema.booking.status, ["agendada", "realizada", "no_show"]),
        eq(schema.booking.isTest, false),
        gte(schema.booking.scheduledAt, desde),
        lt(schema.booking.scheduledAt, hasta),
        sql`${cajaCobro.id} is null`
      )
    )
    .orderBy(asc(schema.booking.scheduledAt));
  return filas.map((f) => ({
    bookingId: f.booking.id,
    scheduledAt: f.booking.scheduledAt.toISOString(),
    contacto: f.contacto,
    barberoId: f.booking.barberoId,
    barbero: f.barbero,
    servicioId: f.booking.servicioId,
    servicio: f.servicio,
    precioCents: f.precio,
  }));
}

/** Barberos y servicios para los selectores y el corte por barbero. */
export async function catalogo(organizationId: string) {
  const db = getDb();
  const barberos = await db
    .select({ id: schema.barbero.id, name: schema.barbero.name, active: schema.barbero.active })
    .from(schema.barbero)
    .where(scoped(schema.barbero.organizationId, organizationId))
    .orderBy(asc(schema.barbero.position), asc(schema.barbero.name));
  const servicios = await db
    .select({ id: schema.servicio.id, name: schema.servicio.name, priceCents: schema.servicio.priceCents })
    .from(schema.servicio)
    .where(scoped(schema.servicio.organizationId, organizationId, eq(schema.servicio.active, true)))
    .orderBy(asc(schema.servicio.position), asc(schema.servicio.name));
  return { barberos, servicios };
}
