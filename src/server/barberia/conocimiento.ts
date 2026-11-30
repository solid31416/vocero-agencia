import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { textoDeLocal } from "@/lib/datos-local";
import type { WeekdayKey } from "@/lib/time/slots";
import { agendaEnabled } from "@/server/agenda/flag";
import { listServicios, textoDeServicios } from "@/server/agenda/servicios";
import { getSettings, type WeeklyHours } from "@/server/agenda/settings";
import { leerDatosLocal } from "./local";

/**
 * Barbería — lo que el negocio ya capturó en Ajustes, como texto para el
 * agente: datos del local, horario y servicios con precio. Lo reciben IGUAL el
 * agente (`/api/bot/profile`) y el juez del Laboratorio: si el juez no lo
 * viera, calificaría como inventado un precio real.
 */

const DIAS: [WeekdayKey, string][] = [
  ["mon", "Lunes"],
  ["tue", "Martes"],
  ["wed", "Miércoles"],
  ["thu", "Jueves"],
  ["fri", "Viernes"],
  ["sat", "Sábado"],
  ["sun", "Domingo"],
];

/** Pura: el horario semanal como texto, o null si ningún día abre. */
export function textoDeHorario(horario: WeeklyHours): string | null {
  if (!DIAS.some(([k]) => horario[k]?.length)) return null;
  return [
    "Horario normal de la barbería (dice cuándo abre, no si hay lugar: para citas consulta siempre la disponibilidad):",
    ...DIAS.map(([k, dia]) => {
      const tramos = horario[k] ?? [];
      return `- ${dia}: ${tramos.length ? tramos.map((t) => `${t.start} a ${t.end}`).join(" y ") : "cerrado"}`;
    }),
  ].join("\n");
}

/** Solo el horario que el dueño guardó: el de fábrica no es el de su barbería. */
async function horarioGuardado(organizationId: string): Promise<string | null> {
  const [fila] = await getDb()
    .select({ organizationId: schema.calendarSettings.organizationId })
    .from(schema.calendarSettings)
    .where(scoped(schema.calendarSettings.organizationId, organizationId))
    .limit(1);
  return fila ? textoDeHorario((await getSettings(organizationId)).weeklyHours) : null;
}

/** Un dato que no se pudo leer no deja al agente sin su perfil: se omite y queda en el log. */
async function oNada(nombre: string, leer: Promise<string | null>): Promise<string | null> {
  try {
    return await leer;
  } catch (err) {
    console.error(`[conocimiento] no se pudo leer ${nombre}:`, err);
    return null;
  }
}

export async function conocimientoDelNegocio(organizationId: string): Promise<string | null> {
  const servicios = listServicios(organizationId, { soloActivos: true }).then(textoDeServicios);
  if (!agendaEnabled()) return servicios;
  const partes = await Promise.all([
    oNada("los datos del local", leerDatosLocal(organizationId).then(textoDeLocal)),
    oNada("el horario", horarioGuardado(organizationId)),
    servicios,
  ]);
  return partes.filter(Boolean).join("\n\n") || null;
}
