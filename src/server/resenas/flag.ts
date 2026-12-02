/**
 * Barbería — «Califícanos» (reseñas en Google Maps).
 *
 * Va con los recordatorios de cita (`RECORDATORIOS_CITAS`, que necesita la
 * agenda): el recordatorio es el que abre la ventana de 24 h para preguntar
 * gratis. Además, la barbería lo enciende con su interruptor (apagado de
 * inicio). Sin la bandera, ni el revisor arranca, ni la tarjeta aparece, ni
 * su ruta existe (404).
 */
import { recordatoriosEnabled } from "@/server/recordatorios/flag";

export function resenasEnabled(): boolean {
  return recordatoriosEnabled();
}
