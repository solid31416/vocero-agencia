/**
 * Barbería — Clientes frecuentes.
 *
 * Bandera de despliegue `CLIENTES_FRECUENTES` (necesita `AGENDA`), apagada por
 * defecto (ADR-001). Apagada: no hay vista ni historial y sus rutas dan 404.
 */
import { agendaEnabled } from "@/server/agenda/flag";
import { parsePausaPorHumanoFlag } from "@/server/inbox/pausa-por-humano-flag";

export function frecuentesEnabled(): boolean {
  return agendaEnabled() && parsePausaPorHumanoFlag(process.env.CLIENTES_FRECUENTES);
}
