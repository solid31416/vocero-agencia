/**
 * Barbería — «Vuelve por tu corte».
 *
 * Bandera de despliegue `VUELVE_POR_TU_CORTE`, apagada por defecto (ADR-001).
 * Apagada: el revisor no arranca, la tarjeta no aparece y su ruta da 404.
 */
import { parsePausaPorHumanoFlag } from "@/server/inbox/pausa-por-humano-flag";

export function vuelveEnabled(): boolean {
  return parsePausaPorHumanoFlag(process.env.VUELVE_POR_TU_CORTE);
}
