/**
 * Barbería — la cita que canceló el agente porque el cliente se lo pidió.
 *
 * Va en las notas: la barbería ve quién la canceló, y el agente no le dice
 * después al cliente que la canceló el equipo.
 */

const LINEA = "Cancelada por el agente, a petición del cliente.";

export function notasDeCancelada(notas: string | null | undefined): string {
  return notas ? `${notas}\n${LINEA}` : LINEA;
}

/** La cita vuelve a estar agendada: ya no la canceló nadie. */
export function notasDeReabierta(notas: string | null | undefined): string | null {
  const resto = (notas ?? "").split("\n").filter((l) => l !== LINEA).join("\n");
  return resto || null;
}

export function laCanceloElAgente(notas: string | null | undefined): boolean {
  return (notas ?? "").split("\n").includes(LINEA);
}
