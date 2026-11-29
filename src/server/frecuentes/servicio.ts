import { and, asc, eq, gt, gte, isNotNull, min } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { perfilCliente, type FrecuenteDto, type PerfilCliente, type Visita } from "@/lib/frecuentes";
import { cajaEnabled } from "@/server/caja/flag";
import { asegurarTablas, cajaCobro } from "@/server/caja/store";

/**
 * Barbería — Clientes frecuentes: las visitas salen de las citas REALIZADAS
 * (las de prueba no cuentan) y, si la Caja está encendida, lo cobrado en cada
 * una. Sin Caja el gasto se estima con el precio de lista del servicio.
 */

const DIA_MS = 86_400_000;
/** Cuánto historial se mira (más atrás no cambia a quién escribirle hoy). */
const HISTORIAL_DIAS = 730;

type FilaVisita = {
  contactId: string;
  nombre: string;
  telefono: string | null;
  bookingId: string;
  en: Date;
  barbero: string | null;
  servicio: string | null;
  precioCents: number | null;
};

async function cobrosPorCita(organizationId: string): Promise<Map<string, number>> {
  if (!cajaEnabled()) return new Map();
  await asegurarTablas();
  const filas = await getDb()
    .select({ bookingId: cajaCobro.bookingId, montoCents: cajaCobro.montoCents })
    .from(cajaCobro)
    .where(and(eq(cajaCobro.organizationId, organizationId), isNotNull(cajaCobro.bookingId)));
  return new Map(filas.map((f) => [f.bookingId!, f.montoCents]));
}

async function visitas(organizationId: string, ahora: Date, contactId?: string): Promise<FilaVisita[]> {
  const b = schema.booking;
  const desde = new Date(ahora.getTime() - HISTORIAL_DIAS * DIA_MS);
  return getDb()
    .select({
      contactId: schema.contact.id,
      nombre: schema.contact.name,
      telefono: schema.contact.phone,
      bookingId: b.id,
      en: b.scheduledAt,
      barbero: schema.barbero.name,
      servicio: schema.servicio.name,
      precioCents: schema.servicio.priceCents,
    })
    .from(b)
    .innerJoin(schema.contact, eq(schema.contact.id, b.contactId))
    .leftJoin(schema.barbero, eq(schema.barbero.id, b.barberoId))
    .leftJoin(schema.servicio, eq(schema.servicio.id, b.servicioId))
    .where(
      scoped(
        b.organizationId,
        organizationId,
        eq(b.kind, "session"),
        eq(b.status, "realizada"),
        eq(b.isTest, false),
        gte(b.scheduledAt, desde),
        contactId ? eq(b.contactId, contactId) : isNotNull(b.contactId)
      )
    )
    .orderBy(asc(b.scheduledAt));
}

async function proximasCitas(organizationId: string, ahora: Date, contactId?: string): Promise<Map<string, Date>> {
  const b = schema.booking;
  const filas = await getDb()
    .select({ contactId: b.contactId, en: min(b.scheduledAt) })
    .from(b)
    .where(
      scoped(
        b.organizationId,
        organizationId,
        eq(b.kind, "session"),
        eq(b.status, "agendada"),
        eq(b.isTest, false),
        gt(b.scheduledAt, ahora),
        contactId ? eq(b.contactId, contactId) : isNotNull(b.contactId)
      )
    )
    .groupBy(b.contactId);
  return new Map(filas.filter((f) => f.contactId && f.en).map((f) => [f.contactId!, f.en!]));
}

function aVisita(f: FilaVisita, cobros: Map<string, number>): Visita {
  return {
    en: f.en,
    barbero: f.barbero,
    servicio: f.servicio,
    pagadoCents: cobros.get(f.bookingId) ?? null,
    precioCents: f.precioCents,
  };
}

function perfil(lista: Visita[], ahora: Date, proxima: Date | null): PerfilCliente | null {
  const haceUnAnio = ahora.getTime() - 365 * DIA_MS;
  return perfilCliente(lista, ahora, proxima, lista.filter((v) => v.en.getTime() >= haceUnAnio).length);
}

/** Todos los clientes con al menos una visita en los últimos 2 años. */
export async function listaFrecuentes(organizationId: string, ahora = new Date()): Promise<FrecuenteDto[]> {
  const [filas, cobros, proximas] = await Promise.all([
    visitas(organizationId, ahora),
    cobrosPorCita(organizationId),
    proximasCitas(organizationId, ahora),
  ]);
  const porCliente = new Map<string, { nombre: string; telefono: string | null; visitas: Visita[] }>();
  for (const f of filas) {
    const c = porCliente.get(f.contactId) ?? { nombre: f.nombre, telefono: f.telefono, visitas: [] };
    c.visitas.push(aVisita(f, cobros));
    porCliente.set(f.contactId, c);
  }
  const out: FrecuenteDto[] = [];
  for (const [contactId, c] of porCliente) {
    const p = perfil(c.visitas, ahora, proximas.get(contactId) ?? null);
    if (p) out.push({ ...p, contactId, nombre: c.nombre, telefono: c.telefono });
  }
  return out;
}

export type HistorialDto = {
  perfil: PerfilCliente | null;
  ultimas: { en: string; barbero: string | null; servicio: string | null; pagadoCents: number | null }[];
};

/** La ficha de UN cliente: su perfil y sus últimas visitas. */
export async function historialCliente(organizationId: string, contactId: string, ahora = new Date()): Promise<HistorialDto> {
  const [filas, cobros, proximas] = await Promise.all([
    visitas(organizationId, ahora, contactId),
    cobrosPorCita(organizationId),
    proximasCitas(organizationId, ahora, contactId),
  ]);
  const lista = filas.map((f) => aVisita(f, cobros));
  return {
    perfil: perfil(lista, ahora, proximas.get(contactId) ?? null),
    ultimas: lista
      .slice(-5)
      .reverse()
      .map((v) => ({ en: v.en.toISOString(), barbero: v.barbero, servicio: v.servicio, pagadoCents: v.pagadoCents })),
  };
}
