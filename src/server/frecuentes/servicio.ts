import { asc, eq, gt, gte, isNotNull, min } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { perfilCliente, RITMO_POR_DEFECTO_DIAS, type FrecuenteDto, type PerfilCliente, type Visita } from "@/lib/frecuentes";
import { semanasDelCliente } from "@/lib/vuelve";
import { vuelveEnabled } from "@/server/vuelve/flag";
import { leerConfig } from "@/server/vuelve/store";

/**
 * Barbería — Clientes frecuentes: las visitas salen de las citas REALIZADAS
 * (las de prueba no cuentan). El gasto es aproximado: el precio de lista del
 * servicio, en las citas que tienen uno.
 *
 * Cuándo le toca a cada quien sale de la MISMA regla que «Vuelve por tu
 * corte» (`semanasDelCliente`): lo que dijo el cliente en su ficha, si no
 * sus visitas, si no las semanas generales. Así la lista y el aviso coinciden.
 */

const DIA_MS = 86_400_000;
/** Cuánto historial se mira (más atrás no cambia a quién escribirle hoy). */
const HISTORIAL_DIAS = 730;

type FilaVisita = {
  contactId: string;
  nombre: string;
  telefono: string | null;
  ficha: Record<string, unknown> | null;
  en: Date;
  barbero: string | null;
  servicio: string | null;
  precioCents: number | null;
};

async function visitas(organizationId: string, ahora: Date, contactId?: string): Promise<FilaVisita[]> {
  const b = schema.booking;
  const desde = new Date(ahora.getTime() - HISTORIAL_DIAS * DIA_MS);
  return getDb()
    .select({
      contactId: schema.contact.id,
      nombre: schema.contact.name,
      telefono: schema.contact.phone,
      ficha: schema.contact.ficha,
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

function aVisita(f: FilaVisita): Visita {
  return {
    en: f.en,
    barbero: f.barbero,
    servicio: f.servicio,
    precioCents: f.precioCents,
  };
}

/** Las semanas generales: las de «Vuelve por tu corte» si está encendido; si no, 4. */
async function semanasGenerales(organizationId: string): Promise<number> {
  const porDefecto = Math.round(RITMO_POR_DEFECTO_DIAS / 7);
  if (!vuelveEnabled()) return porDefecto;
  return (await leerConfig(organizationId).catch(() => null))?.semanas ?? porDefecto;
}

function perfil(
  lista: Visita[],
  ahora: Date,
  proxima: Date | null,
  ficha: Record<string, unknown> | null,
  general: number
): PerfilCliente | null {
  const haceUnAnio = ahora.getTime() - 365 * DIA_MS;
  // Las visitas del último año, como el aviso.
  const delAnio = lista.filter((v) => v.en.getTime() >= haceUnAnio);
  const { semanas } = semanasDelCliente(ficha, delAnio.map((v) => v.en), general);
  return perfilCliente(lista, ahora, proxima, delAnio.length, semanas * 7);
}

/** Todos los clientes con al menos una visita en los últimos 2 años. */
export async function listaFrecuentes(organizationId: string, ahora = new Date()): Promise<FrecuenteDto[]> {
  const [filas, proximas, general] = await Promise.all([
    visitas(organizationId, ahora),
    proximasCitas(organizationId, ahora),
    semanasGenerales(organizationId),
  ]);
  const porCliente = new Map<
    string,
    { nombre: string; telefono: string | null; ficha: Record<string, unknown> | null; visitas: Visita[] }
  >();
  for (const f of filas) {
    const c = porCliente.get(f.contactId) ?? { nombre: f.nombre, telefono: f.telefono, ficha: f.ficha, visitas: [] };
    c.visitas.push(aVisita(f));
    porCliente.set(f.contactId, c);
  }
  const out: FrecuenteDto[] = [];
  for (const [contactId, c] of porCliente) {
    const p = perfil(c.visitas, ahora, proximas.get(contactId) ?? null, c.ficha, general);
    if (p) out.push({ ...p, contactId, nombre: c.nombre, telefono: c.telefono });
  }
  return out;
}

export type HistorialDto = {
  perfil: PerfilCliente | null;
  ultimas: { en: string; barbero: string | null; servicio: string | null }[];
};

/** La ficha de UN cliente: su perfil y sus últimas visitas. */
export async function historialCliente(organizationId: string, contactId: string, ahora = new Date()): Promise<HistorialDto> {
  const [filas, proximas, general] = await Promise.all([
    visitas(organizationId, ahora, contactId),
    proximasCitas(organizationId, ahora, contactId),
    semanasGenerales(organizationId),
  ]);
  const lista = filas.map(aVisita);
  return {
    perfil: perfil(lista, ahora, proximas.get(contactId) ?? null, filas[0]?.ficha ?? null, general),
    ultimas: lista
      .slice(-5)
      .reverse()
      .map((v) => ({ en: v.en.toISOString(), barbero: v.barbero, servicio: v.servicio })),
  };
}
