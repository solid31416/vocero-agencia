import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { dayLabelInTz, timeInTz } from "@/lib/time/slots";
import { agendasParaAgente } from "@/server/agenda/barberos";
import { agendaEnabled } from "@/server/agenda/flag";
import { getSettings } from "@/server/agenda/settings";

/**
 * Barbería — los hechos que el juez del Laboratorio no puede ver en el chat:
 * qué día es, qué barberos hay y qué citas quedaron de verdad. Sin ellos
 * marcaba como inventado «hoy abrimos de 10 a 8» y no podía saber si una cita
 * confirmada existía.
 */

export type CitaDelCaso = {
  scheduledAt: Date;
  status: "agendada" | "realizada" | "no_show" | "cancelada";
  barbero: string | null;
};

/** Pura: las citas que dejó la conversación, como una línea SISTEMA. */
export function textoDeCitas(citas: CitaDelCaso[], timezone: string, ahora: Date): string {
  const activas = citas.filter((c) => c.status === "agendada");
  const canceladas = citas.filter((c) => c.status === "cancelada").length;
  const fin = canceladas ? ` Canceladas: ${canceladas}.` : "";
  if (activas.length === 0) {
    return `Al terminar, esta conversación no dejó ninguna cita activa en la agenda.${fin}`;
  }
  const lista = activas
    .map((c) => {
      const en = c.scheduledAt.toISOString();
      const con = c.barbero ? ` con ${c.barbero}` : "";
      return `${dayLabelInTz(en, timezone, ahora)}, ${timeInTz(en, timezone)}${con}`;
    })
    .join("; ");
  return `Al terminar, citas activas de esta conversación en la agenda: ${activas.length} (${lista}).${fin}`;
}

/** Pura: la fecha del negocio y, si hay agenda, sus barberos. */
export function textoEnVivo(input: {
  ahora: Date;
  timezone: string;
  /** null ⇒ no se sabe (agenda apagada o no se pudo leer). */
  barberos: string[] | null;
}): string {
  const en = input.ahora.toISOString();
  const lineas = [
    `Fecha y hora al empezar la conversación: ${dayLabelInTz(en, input.timezone, input.ahora)}, ${timeInTz(en, input.timezone)} (${input.timezone}).`,
  ];
  if (input.barberos) {
    lineas.push(
      input.barberos.length
        ? `Barberos con agenda: ${input.barberos.join(", ")}.`
        : "No hay barberos registrados: es una sola agenda."
    );
  }
  return lineas.join("\n");
}

/** Un hecho que no se pudo leer no tira la corrida: se omite y queda en el log. */
export async function leerEnVivo(organizationId: string, ahora: Date): Promise<string | null> {
  try {
    const [{ timezone }, agendas] = await Promise.all([
      getSettings(organizationId),
      agendaEnabled() ? agendasParaAgente(organizationId) : null,
    ]);
    return textoEnVivo({ ahora, timezone, barberos: agendas?.map((a) => a.name) ?? null });
  } catch (err) {
    console.error("[lab] no se pudo leer la fecha o los barberos para el juez:", err);
    return null;
  }
}

export async function leerCitasDelCaso(
  organizationId: string,
  conversationId: string,
  ahora: Date
): Promise<string | null> {
  if (!agendaEnabled()) return null;
  try {
    const [{ timezone }, citas] = await Promise.all([
      getSettings(organizationId),
      getDb()
        .select({
          scheduledAt: schema.booking.scheduledAt,
          status: schema.booking.status,
          barbero: schema.barbero.name,
        })
        .from(schema.booking)
        .leftJoin(schema.barbero, eq(schema.barbero.id, schema.booking.barberoId))
        .where(
          scoped(
            schema.booking.organizationId,
            organizationId,
            eq(schema.booking.conversationId, conversationId),
            eq(schema.booking.kind, "session"),
            eq(schema.booking.isTest, true)
          )
        )
        .orderBy(asc(schema.booking.scheduledAt)),
    ]);
    return textoDeCitas(citas, timezone, ahora);
  } catch (err) {
    console.error("[lab] no se pudieron leer las citas del caso:", err);
    return null;
  }
}
