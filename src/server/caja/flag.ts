/**
 * Barbería — Caja y comisiones.
 *
 * Bandera de despliegue `CAJA`, apagada por defecto (ADR-001). Apagada: no hay
 * entrada en el menú, la pantalla y sus rutas dan 404.
 */
import { parsePausaPorHumanoFlag } from "@/server/inbox/pausa-por-humano-flag";

export function cajaEnabled(): boolean {
  return parsePausaPorHumanoFlag(process.env.CAJA);
}
