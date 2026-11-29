import { and, asc, count, eq, gt, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { scoped } from "@/lib/db/tenant";
import { normalizarTelefono, type HorarioPublico, type ReservaInput } from "@/lib/reservas";
import { dayIsoInTz, timeInTz } from "@/lib/time/slots";
import { computeAvailability } from "@/server/agenda/availability";
import { BookingError, createSessionBooking } from "@/server/agenda/service";
import { getSettings } from "@/server/agenda/settings";
import { getBranding } from "@/server/branding";
import { resolveInstanceOrg } from "@/server/bot/auth";
import { findWhatsappContact } from "@/server/inbox/identity";

/**
 * Barbería — Reservas en línea: lo que ve y hace un cliente SIN cuenta.
 * Solo expone lo que ya es público en una barbería (nombre, servicios con
 * precio, barberos y horas libres); nunca citas, clientes ni teléfonos.
 */

/** Más de esto por cliente y por adelantado huele a abuso. */
export const MAX_CITAS_POR_VENIR = 2;

export async function organizacion(): Promise<string | null> {
  return resolveInstanceOrg();
}

export async function infoPublica(organizationId: string) {
  const db = getDb();
  const [branding, servicios, barberos, ajustes] = await Promise.all([
    getBranding(organizationId),
    db
      .select({
        id: schema.servicio.id,
        name: schema.servicio.name,
        description: schema.servicio.description,
        priceCents: schema.servicio.priceCents,
        durationMinutes: schema.servicio.durationMinutes,
      })
      .from(schema.servicio)
      .where(scoped(schema.servicio.organizationId, organizationId, eq(schema.servicio.active, true)))
      .orderBy(asc(schema.servicio.position), asc(schema.servicio.name)),
    db
      .select({ id: schema.barbero.id, name: schema.barbero.name, description: schema.barbero.description })
      .from(schema.barbero)
      .where(scoped(schema.barbero.organizationId, organizationId, eq(schema.barbero.active, true)))
      .orderBy(asc(schema.barbero.position), asc(schema.barbero.name)),
    getSettings(organizationId),
  ]);
  return {
    negocio: { nombre: branding.name, logo: Boolean(branding.favicon), color: branding.accent },
    servicios,
    barberos,
    timezone: ajustes.timezone,
  };
}

/** Las horas libres de todos los días agendables (con un barbero o con todos). */
export async function horariosPublicos(organizationId: string, barberoId: string | null): Promise<HorarioPublico[]> {
  const settings = await getSettings(organizationId);
  const libres = await computeAvailability(organizationId, { settings, barberoId });
  return libres.map((s) => ({
    startUtc: s.startUtc,
    dayIso: dayIsoInTz(new Date(s.startUtc), settings.timezone),
    time: timeInTz(s.startUtc, settings.timezone),
    barbero: s.agenda ? { id: s.agenda.id, name: s.agenda.name } : null,
  }));
}

export class ReservaError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "ReservaError";
  }
}

/** Agenda la cita: busca (o crea) al cliente por su WhatsApp y ocupa la hora. */
export async function reservar(organizationId: string, input: ReservaInput) {
  const db = getDb();
  const telefono = normalizarTelefono(input.telefono);
  if (!telefono) throw new ReservaError(422, "telefono", "Escribe tu WhatsApp a 10 dígitos");

  const [servicio] = await db
    .select({ id: schema.servicio.id, name: schema.servicio.name })
    .from(schema.servicio)
    .where(
      scoped(
        schema.servicio.organizationId,
        organizationId,
        eq(schema.servicio.id, input.servicioId),
        eq(schema.servicio.active, true)
      )
    )
    .limit(1);
  if (!servicio) throw new ReservaError(422, "servicio", "Ese servicio ya no está disponible");

  let contacto = await findWhatsappContact(organizationId, {
    identity: telefono,
    phone: telefono,
    waUserId: null,
    profileName: null,
  });
  if (contacto) {
    const [{ n }] = (await db
      .select({ n: count() })
      .from(schema.booking)
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          eq(schema.booking.contactId, contacto.id),
          eq(schema.booking.kind, "session"),
          inArray(schema.booking.status, ["agendada"]),
          gt(schema.booking.scheduledAt, new Date())
        )
      )) as [{ n: number }];
    if (n >= MAX_CITAS_POR_VENIR) {
      throw new ReservaError(
        409,
        "muchas_citas",
        "Ya tienes citas apartadas. Si quieres cambiarlas, escríbenos por WhatsApp."
      );
    }
  } else {
    const [nuevo] = await db
      .insert(schema.contact)
      .values({
        id: newId("contact"),
        organizationId,
        name: input.nombre,
        phone: telefono,
        waIdentity: telefono,
        notes: "Llegó por la página de reservas.",
      })
      .onConflictDoNothing({
        target: [schema.contact.organizationId, schema.contact.channel, schema.contact.waIdentity],
      })
      .returning();
    contacto =
      nuevo ??
      (await findWhatsappContact(organizationId, { identity: telefono, phone: telefono, waUserId: null, profileName: null }));
    if (!contacto) throw new ReservaError(500, "contacto", "No pudimos guardar tus datos. Intenta de nuevo.");
  }

  try {
    const r = await createSessionBooking({
      organizationId,
      startUtc: input.startUtc,
      source: "manual",
      contactId: contacto.id,
      notes: `Reservó en línea: ${input.nombre}, ${servicio.name}.`,
      requireOffer: false,
      barberoId: input.barberoId,
      servicioId: servicio.id,
    });
    const settings = await getSettings(organizationId);
    const [barbero] = r.booking.barberoId
      ? await db
          .select({ name: schema.barbero.name })
          .from(schema.barbero)
          .where(and(eq(schema.barbero.id, r.booking.barberoId)))
          .limit(1)
      : [];
    return {
      id: r.booking.id,
      startUtc: r.booking.scheduledAt.toISOString(),
      dayIso: dayIsoInTz(r.booking.scheduledAt, settings.timezone),
      time: timeInTz(r.booking.scheduledAt.toISOString(), settings.timezone),
      servicio: servicio.name,
      barbero: barbero?.name ?? null,
    };
  } catch (err) {
    if (err instanceof BookingError) {
      if (err.code === "slot_taken" || err.code === "slot_not_offered") {
        throw new ReservaError(409, "ocupado", "Alguien acaba de apartar esa hora. Elige otra, por favor.");
      }
      throw new ReservaError(422, err.code, "Esa hora ya no está disponible. Elige otra, por favor.");
    }
    throw err;
  }
}

/** true si esta IP ya hizo demasiadas reservas en los últimos 15 minutos. */
export function frenado(req: Request, ahora = Date.now()): boolean {
  return !checkRateLimit(`reservas:${clientIp(req.headers)}`, { windowMs: 15 * 60_000, max: 6 }, ahora).allowed;
}
