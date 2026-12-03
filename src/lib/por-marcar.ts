import { z } from "zod";

/**
 * Barbería — «Por marcar»: las citas que ya pasaron su hora y nadie marcó si
 * el cliente asistió. El dueño pidió (2026-12-02) que, pasado un tiempo de
 * espera después de la hora de la cita, aparezca con dos botones (asistió /
 * no asistió) y un aviso.
 *
 * Marcar importa: solo una cita realizada cuenta como corte para Clientes
 * frecuentes y para «Vuelve por tu corte».
 *
 * 2026-12-03: al terminar el día (medianoche de la barbería) lo que nadie
 * marcó queda como «Asistió» solo (`src/server/por-marcar/marcar-sola.ts`),
 * así el dueño solo marca a los que no vinieron. Se apaga en «Por marcar».
 */

/** Minutos de espera por defecto después de la hora de la cita (por si el cliente llega tarde). */
export const ESPERA_POR_MARCAR_MIN = 15;

/** ¿Ya toca marcar esta cita? Desde su hora más la espera. */
export function tocaMarcar(scheduledAtMs: number, nowMs: number, esperaMin = ESPERA_POR_MARCAR_MIN): boolean {
  return scheduledAtMs + esperaMin * 60_000 <= nowMs;
}

/** La dirección de la pestaña (también la del aviso del sistema). */
export const URL_POR_MARCAR = "/bookings/por-marcar";

/** Barbería — el tiempo de espera lo elige cada barbería (2026-12-02). */
export const ESPERA_MIN_MIN = 1;
export const ESPERA_MAX_MIN = 240;

export const esperaSchema = z.object({
  esperaMin: z.number().int().min(ESPERA_MIN_MIN).max(ESPERA_MAX_MIN),
});

/**
 * Barbería (2026-12-03) — «Marcar Asistió sola». Al terminar el día (a la
 * medianoche de la barbería), la cita que siga sin marcar queda como
 * «Asistió»: casi todos los clientes llegan, y así el dueño solo marca a los
 * que no vinieron. Encendido por defecto; se apaga en «Por marcar».
 */
export const MARCAR_SOLA_POR_DEFECTO = true;
export const NOTA_MARCADA_SOLA = "✔ Asistió: se marcó sola al terminar el día (nadie la marcó)";

/** Lo que se puede cambiar en «Por marcar»: la espera, marcar sola, o los dos. */
export const ajustesPorMarcarSchema = z
  .object({
    esperaMin: z.number().int().min(ESPERA_MIN_MIN).max(ESPERA_MAX_MIN).optional(),
    marcarSola: z.boolean().optional(),
  })
  .refine((v) => v.esperaMin !== undefined || v.marcarSola !== undefined, {
    message: "Nada que guardar",
  });
