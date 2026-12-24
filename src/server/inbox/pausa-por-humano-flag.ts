/**
 * Módulos de la agencia (Treviño AI) — cómo se lee una bandera on/off.
 *
 * En el fork de Domos este archivo también traía `PAUSAR_IA_AL_RESPONDER`;
 * desde la 2.8/2.11 Vocero ya pausa la IA solo (068/076), así que aquí queda
 * únicamente el lector que comparten las demás banderas de la agencia.
 *
 * Se lee de `process.env` directo, igual que `agendaEnabled()`: preguntar si
 * una feature existe no puede depender de que TODO el entorno valide.
 */

const ON_VALUES = new Set(["on", "1", "true", "si", "sí", "yes"]);

export function parsePausaPorHumanoFlag(raw: string | undefined): boolean {
  return ON_VALUES.has((raw ?? "").trim().toLowerCase());
}
