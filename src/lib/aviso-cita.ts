import { fechaYHora, primerNombre } from "@/lib/recordatorios";

/**
 * Barbería — lo que se le escribe al cliente cuando el EQUIPO mueve o cancela
 * su cita desde Citas. Puro: los datos salen de la cita ya guardada.
 */

export type CambioDeCita = "movida" | "cancelada";

/** Cómo le fue al aviso, para decirlo en la pantalla. */
export type AvisoDto = { enviado: boolean; motivo: string | null };

/** Si se le puede avisar ahora (se pregunta antes de mover o cancelar). */
export type PuedeAvisarDto = { puede: boolean; motivo: string | null };

export const SIN_CHAT = "No tiene una conversación de WhatsApp: avísale por teléfono.";
export const SIN_VENTANA =
  "Han pasado más de 24 horas desde su último mensaje y WhatsApp no deja escribirle: avísale por teléfono.";

export function textoDeCambio(
  cambio: CambioDeCita,
  cita: {
    cliente: string | null;
    /** null: la del propio cliente. */
    paraQuien: string | null;
    cuando: Date;
    barbero: string | null;
  },
  zona: string
): string {
  const nombre = primerNombre(cita.cliente);
  const hola = nombre ? `Hola, ${nombre}.` : "Hola.";
  const { fecha, hora } = fechaYHora(cita.cuando, zona);
  const cuando = `${fecha}, ${hora}${cita.barbero ? `, con ${cita.barbero}` : ""}`;
  const cual = cita.paraQuien ? `la cita para ${cita.paraQuien}` : "tu cita";
  return cambio === "movida"
    ? `${hola} Cambiamos ${cual}. Quedó así: ${cuando}. Si no te queda bien, escríbenos por aquí.`
    : `${hola} Cancelamos ${cual}: ${cuando}. Si quieres otro horario, escríbenos por aquí.`;
}
