import { and, asc, eq, gte, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { todayInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import {
  moverMes,
  totalComision,
  type CitaComision,
  type EstadoCita,
  type ReporteComision,
} from "@/lib/comision";
import { businessTimezone } from "@/server/analytics/period";
import { getBranding } from "@/server/branding";
import { leerComision } from "./store";

/** El mes actual en la zona de la barbería («AAAA-MM»). */
export function mesActual(ahora: Date, tz: string): string {
  return todayInTz(ahora, tz).slice(0, 7);
}

/** Inicio y fin (UTC) de un mes de calendario en la zona de la barbería. */
export function limitesDelMes(mes: string, tz: string): { inicio: Date; fin: Date } {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const inicio = zonedWallClockToUtc(`${mes}-01`, "00:00", tz) ?? new Date(Date.UTC(y, m - 1, 1));
  const fin = zonedWallClockToUtc(`${moverMes(mes, 1)}-01`, "00:00", tz) ?? new Date(Date.UTC(y, m, 1));
  return { inicio, fin };
}

/**
 * Las citas que Peter apartó en el mes (por el día en que las apartó).
 * Asistió o no, da igual; las canceladas se cuentan aparte y no se cobran.
 */
export async function reporteComision(
  organizationId: string,
  mes: string | null,
  ahora = new Date()
): Promise<ReporteComision> {
  const timezone = await businessTimezone(organizationId);
  const elMes = mes ?? mesActual(ahora, timezone);
  const { inicio, fin } = limitesDelMes(elMes, timezone);
  const b = schema.booking;

  const [filas, config, marca] = await Promise.all([
    getDb()
      .select({
        id: b.id,
        createdAt: b.createdAt,
        scheduledAt: b.scheduledAt,
        status: b.status,
        cliente: schema.contact.name,
        telefono: schema.contact.phone,
        identidad: schema.contact.waIdentity,
        barbero: schema.barbero.name,
        servicio: schema.servicio.name,
      })
      .from(b)
      .leftJoin(schema.contact, eq(schema.contact.id, b.contactId))
      .leftJoin(schema.barbero, eq(schema.barbero.id, b.barberoId))
      .leftJoin(schema.servicio, eq(schema.servicio.id, b.servicioId))
      .where(
        and(
          scoped(b.organizationId, organizationId),
          eq(b.kind, "session"),
          eq(b.source, "ai"),
          eq(b.isTest, false),
          gte(b.createdAt, inicio),
          lt(b.createdAt, fin)
        )
      )
      .orderBy(asc(b.createdAt)),
    leerComision(organizationId),
    // El nombre que se ve en la app (Ajustes → Marca), no el interno de la cuenta.
    getBranding(organizationId),
  ]);

  const citas: CitaComision[] = [];
  let canceladas = 0;
  for (const f of filas) {
    if (f.status === "cancelada") {
      canceladas++;
      continue;
    }
    citas.push({
      id: f.id,
      apartadaEn: f.createdAt.toISOString(),
      citaEn: f.scheduledAt.toISOString(),
      cliente: f.cliente?.trim() || f.telefono || f.identidad || "Cliente sin nombre",
      barbero: f.barbero ?? null,
      servicio: f.servicio ?? null,
      estado: f.status as EstadoCita,
    });
  }

  return {
    mes: elMes,
    timezone,
    pesosPorCitaCents: config.pesosPorCitaCents,
    visibleAdmin: config.visibleAdmin,
    citas,
    canceladas,
    totalCents: totalComision(citas.length, config.pesosPorCitaCents),
    negocio: marca.name,
    generadoEn: ahora.toISOString(),
  };
}
