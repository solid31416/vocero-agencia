import { and, count, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { DEFAULT_BRANDING } from "@/lib/branding";
import type { WeeklyHours } from "@/server/agenda/settings";
import { getBranding } from "@/server/branding";
import { getSettings } from "@/server/agenda/settings";

/**
 * Barbería — el asistente de arranque. Lo mínimo para que una barbería
 * recién instalada funcione el primer día: su nombre (y logo), quién atiende,
 * qué cobra y cuándo abre. WhatsApp, la IA y el agente vienen después y no
 * detienen el arranque: sin ellos el CRM ya agenda, cobra y recibe reservas.
 */

export type EstadoArranque = {
  negocio: { nombre: string; color: string; moneda: string; logo: boolean; listo: boolean };
  barberos: { nombres: string[]; listo: boolean };
  servicios: { lista: { name: string; priceCents: number; durationMinutes: number }[]; listo: boolean };
  horario: { weeklyHours: WeeklyHours; slotMinutes: number; timezone: string; listo: boolean };
  completo: boolean;
};

export async function estadoArranque(organizationId: string): Promise<EstadoArranque> {
  const db = getDb();
  const [branding, barberos, servicios, ajustes, [fila]] = await Promise.all([
    getBranding(organizationId),
    db
      .select({ name: schema.barbero.name })
      .from(schema.barbero)
      .where(scoped(schema.barbero.organizationId, organizationId, eq(schema.barbero.active, true)))
      .orderBy(schema.barbero.position),
    db
      .select({
        name: schema.servicio.name,
        priceCents: schema.servicio.priceCents,
        durationMinutes: schema.servicio.durationMinutes,
      })
      .from(schema.servicio)
      .where(scoped(schema.servicio.organizationId, organizationId, eq(schema.servicio.active, true)))
      .orderBy(schema.servicio.position),
    getSettings(organizationId),
    // El horario cuenta como listo cuando el dueño lo guardó (hay fila), no
    // por los valores de fábrica (L-V 9 a 18), que casi nunca son los de una barbería.
    db
      .select({ n: count() })
      .from(schema.calendarSettings)
      .where(and(eq(schema.calendarSettings.organizationId, organizationId))),
  ]);

  const negocioListo = branding.name.trim() !== "" && branding.name !== DEFAULT_BRANDING.name;
  const e: Omit<EstadoArranque, "completo"> = {
    negocio: {
      nombre: negocioListo ? branding.name : "",
      color: branding.accent,
      moneda: branding.currency,
      logo: Boolean(branding.favicon),
      listo: negocioListo,
    },
    barberos: { nombres: barberos.map((b) => b.name), listo: barberos.length > 0 },
    servicios: { lista: servicios, listo: servicios.length > 0 },
    horario: {
      weeklyHours: ajustes.weeklyHours,
      slotMinutes: ajustes.slotMinutes,
      timezone: ajustes.timezone,
      listo: (fila?.n ?? 0) > 0,
    },
  };
  return { ...e, completo: e.negocio.listo && e.barberos.listo && e.servicios.listo && e.horario.listo };
}
