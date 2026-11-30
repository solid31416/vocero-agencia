import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { textoDeLocal } from "@/lib/datos-local";
import type { WeekdayKey } from "@/lib/time/slots";
import { listBarberos, type Barbero } from "@/server/agenda/barberos";
import { agendaEnabled } from "@/server/agenda/flag";
import { listServicios, textoDeServicios } from "@/server/agenda/servicios";
import { getSettings, type WeeklyHours } from "@/server/agenda/settings";
import { leerDatosLocal } from "./local";

/**
 * Barbería — lo que el negocio ya capturó en Ajustes, como texto para el
 * agente: datos del local, horario, barberos y servicios con precio. Lo reciben IGUAL el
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

/**
 * Pura: los barberos, qué atiende cada uno y cómo saber si uno tiene lugar;
 * null si no hay de dónde escoger. Lo que atiende también le llega a Nea en el
 * contexto, pero el juez solo ve esto: sin ello marcaría como inventada una
 * recomendación real.
 * La consulta de todos trae cada hora UNA vez, con un solo barbero
 * (`libresPorBarbero`). En el Laboratorio pidieron a uno que no salía ahí, y
 * el agente dijo que no tenía lugar cuando tenía libre casi todo el día.
 *
 * OJO: la regla sola no basta. Nea en modo estándar (b2c375b) recibe el
 * nombre en `propose_slots`, pero su `crm.py` no manda `agendaId`: le
 * contestamos la consulta de todos aunque el agente haya pedido a uno. Por eso
 * una barbería usa la Nea de la rama `barberia`, que sí lo manda.
 *
 * Va en el conocimiento y no solo en el rol porque el rol se copia una vez al
 * perfil: las barberías ya instaladas no recibirían el cambio.
 */
export function textoDeBarberos(
  barberos: (Pick<Barbero, "name"> & Partial<Pick<Barbero, "description">>)[]
): string | null {
  if (barberos.length < 2) return null;
  const conDatos = barberos.filter((b) => b.description?.trim());
  return [
    `Barberos: ${barberos.map((b) => b.name).join(", ")}.`,
    ...(conDatos.length > 0
      ? [
          "Qué atiende cada uno (solo de estos hay datos):",
          ...conDatos.map((b) => `- ${b.name}: ${b.description!.trim()}`),
          "Si preguntan con quién ir o quién es mejor, pregunta qué corte o estilo buscan si no lo han dicho y recomienda SOLO con estos datos. No digas que uno es el mejor ni inventes especialidades, experiencia o trato; de quien no tenga datos, no supongas nada. Recomendar no es decir que tiene lugar: eso se consulta en la agenda.",
        ]
      : [
          "No hay datos del estilo de cada barbero. Si preguntan con quién ir o quién es mejor, di que no tienes ese dato, sin inventar especialidades, y ofrece consultar horarios.",
        ]),
    "Si el cliente pide a uno, consulta la disponibilidad CON EL NOMBRE de ese barbero. La consulta de todos muestra un solo barbero por hora: que uno no salga ahí NO significa que esté ocupado. Nunca digas que no tiene lugar ni ofrezcas a otro en su lugar sin haber consultado antes al que pidió.",
  ].join("\n");
}

async function barberosActivos(organizationId: string): Promise<string | null> {
  const barberos = await listBarberos(organizationId, { soloActivos: true });
  return textoDeBarberos(barberos);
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
    oNada("los barberos", barberosActivos(organizationId)),
    servicios,
  ]);
  return partes.filter(Boolean).join("\n\n") || null;
}
