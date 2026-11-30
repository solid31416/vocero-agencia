import { asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { addDaysISO, dayLabelInTz, timeInTz, todayInTz } from "@/lib/time/slots";
import { computeAvailability } from "@/server/agenda/availability";
import { listBarberos, type Barbero } from "@/server/agenda/barberos";
import { agendaEnabled } from "@/server/agenda/flag";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";

/**
 * Barbería — los hechos que el juez del Laboratorio no puede ver en el chat:
 * qué día es, qué barberos hay, qué horas tiene libres cada uno y qué citas
 * quedaron de verdad. Sin ellos marcaba como inventado «hoy abrimos de 10 a 8»,
 * no podía saber si una cita confirmada existía y dio verde a un agente que
 * negó que un barbero tuviera lugar.
 */

/** Cuántos días de horarios libres ve el juez (o menos, si se agenda con menos). */
export const DIAS_LIBRES = 7;

export type AgendaLibre = { nombre: string; inicios: string[] };

/**
 * Pura: lo libre de cada agenda, por día. Las horas seguidas van como «13:00 a
 * 19:30» para no llenar el prompt.
 */
export function textoDeLibres(
  agendas: AgendaLibre[],
  opts: { timezone: string; ahora: Date; dias: number; pasoMinutos: number }
): string {
  const { timezone, ahora, dias, pasoMinutos } = opts;
  const pasoMs = pasoMinutos * 60_000;
  const renglones = agendas.map(({ nombre, inicios }) => {
    const porDia = new Map<string, { desde: string; hasta: string }[]>();
    for (const en of inicios) {
      const dia = dayLabelInTz(en, timezone, ahora);
      const tramos = porDia.get(dia) ?? [];
      const ultimo = tramos.at(-1);
      if (ultimo && Date.parse(en) - Date.parse(ultimo.hasta) === pasoMs) ultimo.hasta = en;
      else tramos.push({ desde: en, hasta: en });
      porDia.set(dia, tramos);
    }
    if (porDia.size === 0) return `- ${nombre}: sin lugar en estos días.`;
    const texto = [...porDia].map(([dia, tramos]) => {
      const horas = tramos.map(({ desde, hasta }) =>
        desde === hasta
          ? timeInTz(desde, timezone)
          : `${timeInTz(desde, timezone)} a ${timeInTz(hasta, timezone)}`
      );
      return `${dia}: ${horas.join(", ")}`;
    });
    return `- ${nombre}: ${texto.join("; ")}.`;
  });
  return [
    `HORARIOS LIBRES para empezar una cita, de hoy y los ${dias - 1} días siguientes, al empezar la conversación («A a B» = cada ${pasoMinutos} min, las dos incluidas; un día que no sale no tiene lugar; las citas de prueba no ocupan lugar):`,
    ...renglones,
  ].join("\n");
}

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

/** Con la misma disponibilidad que consulta el agente, pero barbero por barbero. */
async function leerLibres(
  organizationId: string,
  settings: CalendarSettings,
  barberos: Barbero[],
  ahora: Date
): Promise<string | null> {
  try {
    const dias = Math.min(DIAS_LIBRES, settings.maxDaysAhead + 1);
    const fromISO = todayInTz(ahora, settings.timezone);
    const comun = { fromISO, toISO: addDaysISO(fromISO, dias - 1), now: ahora, settings, barberos };
    const quienes = barberos.length
      ? barberos.map((b) => ({ nombre: b.name, barberoId: b.id }))
      : [{ nombre: "Agenda del negocio", barberoId: null }];
    const agendas = await Promise.all(
      quienes.map(async ({ nombre, barberoId }) => ({
        nombre,
        inicios: (await computeAvailability(organizationId, { ...comun, barberoId })).map(
          (s) => s.startUtc
        ),
      }))
    );
    return textoDeLibres(agendas, {
      timezone: settings.timezone,
      ahora,
      dias,
      pasoMinutos: settings.slotMinutes + settings.bufferMinutes,
    });
  } catch (err) {
    console.error("[lab] no se pudieron leer los horarios libres para el juez:", err);
    return null;
  }
}

/** Un hecho que no se pudo leer no tira la corrida: se omite y queda en el log. */
export async function leerEnVivo(organizationId: string, ahora: Date): Promise<string | null> {
  try {
    const [settings, barberos] = await Promise.all([
      getSettings(organizationId),
      agendaEnabled() ? listBarberos(organizationId, { soloActivos: true }) : null,
    ]);
    const base = textoEnVivo({
      ahora,
      timezone: settings.timezone,
      barberos: barberos?.map((b) => b.name) ?? null,
    });
    const libres = barberos && (await leerLibres(organizationId, settings, barberos, ahora));
    return libres ? `${base}\n${libres}` : base;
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
