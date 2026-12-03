import { and, eq, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { NOTA_MARCADA_SOLA } from "@/lib/por-marcar";
import { todayInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { agendaEnabled } from "@/server/agenda/flag";
import { publish } from "@/server/events/bus";
import { leerMarcarSola } from "./store";

/**
 * Barbería (2026-12-03) — «Marcar Asistió sola».
 *
 * Al terminar el día de la barbería (medianoche en su zona), cada cita que
 * siga agendada y sin marcar queda como «Asistió», con una nota que lo dice.
 * Así «Vuelve por tu corte», «Califícanos» y Clientes frecuentes funcionan
 * sin trabajo extra: el dueño solo marca a los que NO vinieron, durante el
 * día, en «Por marcar». Si se equivocó, «Deshacer» la regresa.
 *
 * - Solo citas (no bloqueos), nunca de prueba, solo de días que ya
 *   terminaron. Lo de hoy espera a la medianoche.
 * - Cada barbería lo puede apagar en «Por marcar».
 * - Un fallo aquí jamás tumba nada: la cita sigue en «Por marcar».
 */

const INTERVALO_MS = 15 * 60_000;
const ZONA_POR_DEFECTO = "America/Mexico_City";

type Estado = { timer: ReturnType<typeof setInterval> | null; corriendo: boolean };
const g = globalThis as unknown as { __voceroMarcarSola?: Estado };
function estado(): Estado {
  g.__voceroMarcarSola ??= { timer: null, corriendo: false };
  return g.__voceroMarcarSola;
}

export function iniciarMarcarSola(): void {
  if (!agendaEnabled()) return;
  const e = estado();
  if (e.timer) return;
  e.timer = setInterval(() => void tandaMarcarSola(), INTERVALO_MS);
  e.timer.unref?.();
  setTimeout(() => void tandaMarcarSola(), 60_000).unref?.();
  console.log("[por-marcar] «marcar Asistió sola» encendido (cada 15 minutos)");
}

/** El inicio de HOY en la zona de la barbería: lo de antes ya terminó su día. */
export function inicioDeHoy(ahora: Date, zona: string): Date {
  return zonedWallClockToUtc(todayInTz(ahora, zona), "00:00", zona) ?? ahora;
}

/** Una pasada por todas las barberías. Devuelve cuántas citas se marcaron. */
export async function tandaMarcarSola(ahora = new Date()): Promise<number> {
  const e = estado();
  if (e.corriendo) return 0;
  e.corriendo = true;
  let total = 0;
  try {
    const ajustes = await getDb()
      .select({ organizationId: schema.calendarSettings.organizationId, zona: schema.calendarSettings.timezone })
      .from(schema.calendarSettings);
    for (const a of ajustes) {
      try {
        if (!(await leerMarcarSola(a.organizationId))) continue;
        total += await marcarLasDeAyer(a.organizationId, a.zona || ZONA_POR_DEFECTO, ahora);
      } catch (err) {
        console.warn(
          `[por-marcar] no se pudieron marcar solas las citas de ${a.organizationId}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  } catch (err) {
    console.warn("[por-marcar] «marcar sola» no pudo revisar:", err instanceof Error ? err.message : err);
  } finally {
    e.corriendo = false;
  }
  return total;
}

async function marcarLasDeAyer(organizationId: string, zona: string, ahora: Date): Promise<number> {
  const b = schema.booking;
  const marcadas = await getDb()
    .update(b)
    .set({
      status: "realizada",
      updatedAt: ahora,
      notes: sql`concat_ws(chr(10), nullif(${b.notes}, ''), ${NOTA_MARCADA_SOLA}::text)`,
    })
    .where(
      scoped(
        b.organizationId,
        organizationId,
        and(
          eq(b.kind, "session"),
          eq(b.status, "agendada"),
          eq(b.isTest, false),
          lt(b.scheduledAt, inicioDeHoy(ahora, zona))
        )
      )
    )
    .returning({ id: b.id });
  for (const m of marcadas) {
    publish(organizationId, { type: "booking.updated", data: { bookingId: m.id } });
  }
  if (marcadas.length) {
    console.info(`[por-marcar] ${marcadas.length} cita(s) de ${organizationId} marcadas solas como «Asistió»`);
  }
  return marcadas.length;
}
