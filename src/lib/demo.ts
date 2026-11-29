import { dayIsoInTz } from "@/lib/time/slots";

/**
 * Barbería — DEMO: lo puro. La demo se reinicia una vez al día, desde las
 * 4:00 de la barbería, para que cada prospecto la encuentre limpia.
 */
export const DEMO_TZ = "America/Mexico_City";
export const HORA_REINICIO = 4;

/** ¿Ya toca el reinicio de esta madrugada? Sin siembra previa, siempre. */
export function tocaReiniciar(ultimo: Date | null, ahora: Date, tz = DEMO_TZ): boolean {
  if (!ultimo) return true;
  if (dayIsoInTz(ultimo, tz) === dayIsoInTz(ahora, tz)) return false;
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(ahora));
  return hora >= HORA_REINICIO;
}
