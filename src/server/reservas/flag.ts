/**
 * Barbería — Reservas en línea (link público para apartar sin WhatsApp).
 *
 * Bandera de despliegue `RESERVAS_EN_LINEA`, apagada por defecto (ADR-001).
 * Necesita la agenda: sin `AGENDA` no hay huecos que ofrecer. Apagada, la
 * página `/reservar` y su API dan 404.
 */
import { agendaEnabled } from "@/server/agenda/flag";
import { parsePausaPorHumanoFlag } from "@/server/inbox/pausa-por-humano-flag";

export function reservasEnabled(): boolean {
  return agendaEnabled() && parsePausaPorHumanoFlag(process.env.RESERVAS_EN_LINEA);
}
