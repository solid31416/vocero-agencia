/**
 * Barbería — instancia de DEMOSTRACIÓN.
 *
 * Bandera de despliegue `DEMO`, apagada por defecto. Encendida, la instancia se
 * llena sola con una barbería de ejemplo y se reinicia cada madrugada. NUNCA en
 * la instancia de un cliente: reiniciar borra clientes, chats y citas.
 */
import { agendaEnabled } from "@/server/agenda/flag";
import { parsePausaPorHumanoFlag } from "@/server/inbox/pausa-por-humano-flag";

export function demoEnabled(): boolean {
  return agendaEnabled() && parsePausaPorHumanoFlag(process.env.DEMO);
}
