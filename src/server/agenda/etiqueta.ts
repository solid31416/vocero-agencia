/**
 * Barbería — De quién es un horario y cómo se dice. Módulo puro y aparte del
 * motor para que el servicio de citas lo use sin arrastrar la disponibilidad.
 */

export type AgendaRef = { id: string; name: string };

/** "lun 7 sep, 11:00 con Toño" — la etiqueta dice con quién. */
export function labelConBarbero(label: string, agenda?: AgendaRef): string {
  return agenda ? `${label} con ${agenda.name}` : label;
}
