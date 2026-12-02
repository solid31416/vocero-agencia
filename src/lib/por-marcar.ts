import { z } from "zod";

/**
 * Barbería — «Por marcar»: las citas que ya pasaron su hora y nadie marcó si
 * el cliente asistió. El dueño pidió (2026-12-02) que, pasado un tiempo de
 * espera después de la hora de la cita, aparezca con dos botones (asistió /
 * no asistió) y un aviso.
 *
 * Marcar importa: solo una cita realizada cuenta como corte para Clientes
 * frecuentes y para «Vuelve por tu corte».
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
