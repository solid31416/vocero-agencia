import { z } from "zod";

/**
 * Barbería — Reservas en línea: lo puro (sin base ni red).
 *
 * El cliente entra al link de la barbería, elige servicio, barbero, día y
 * hora, deja su nombre y su WhatsApp, y queda agendado. La cita es la misma
 * que agenda el operador o el agente: ocupa el horario de ese barbero.
 */

/**
 * El teléfono como lo escribe la gente en México («81 1234 5678»,
 * «+52 1 81…», «044 81…») → la identidad de WhatsApp (52 + 10 dígitos). Con
 * otro código de país se acepta completo (7–15 dígitos). null si no es un
 * teléfono.
 */
export function normalizarTelefono(raw: string): string | null {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  // Prefijos viejos de celular en México.
  if (/^(044|045)\d{10}$/.test(d)) d = d.slice(3);
  if (/^\d{10}$/.test(d)) return `52${d}`;
  if (/^521\d{10}$/.test(d)) return `52${d.slice(3)}`;
  if (/^52\d{10}$/.test(d)) return d;
  if (d.startsWith("52")) return null; // 52 con un número incompleto
  return /^\d{7,15}$/.test(d) ? d : null;
}

export const reservaSchema = z.object({
  servicioId: z.string().trim().min(1).max(60),
  /** El barbero del horario elegido (cada hora dice con quién es). */
  barberoId: z.string().trim().min(1).max(60).nullable(),
  startUtc: z.string().datetime(),
  nombre: z.string().trim().min(2, "Escribe tu nombre").max(80),
  telefono: z
    .string()
    .trim()
    .max(25)
    .refine((t) => normalizarTelefono(t) !== null, "Escribe tu WhatsApp a 10 dígitos"),
  /** Trampa para bots: un humano nunca la ve ni la llena. */
  sitio: z.string().max(200).optional().default(""),
});
export type ReservaInput = z.infer<typeof reservaSchema>;

export type HorarioPublico = {
  startUtc: string;
  dayIso: string;
  time: string;
  barbero: { id: string; name: string } | null;
};

/** Los horarios agrupados por día, en orden. */
export function porDia(horarios: readonly HorarioPublico[]): { dayIso: string; horas: HorarioPublico[] }[] {
  const mapa = new Map<string, HorarioPublico[]>();
  for (const h of [...horarios].sort((a, b) => a.startUtc.localeCompare(b.startUtc))) {
    const lista = mapa.get(h.dayIso) ?? [];
    lista.push(h);
    mapa.set(h.dayIso, lista);
  }
  return [...mapa.entries()].map(([dayIso, horas]) => ({ dayIso, horas }));
}

/**
 * Sin barbero elegido, cada hora sale UNA vez (con el primero libre): al
 * cliente le da igual quién, solo quiere la hora.
 */
export function unaPorHora(horarios: readonly HorarioPublico[]): HorarioPublico[] {
  const vistas = new Set<string>();
  return horarios.filter((h) => (vistas.has(h.startUtc) ? false : (vistas.add(h.startUtc), true)));
}

/** «sáb 29 nov» para los botones de día. */
export function etiquetaDia(dayIso: string): { semana: string; dia: string } {
  const d = new Date(`${dayIso}T12:00:00Z`);
  const semana = new Intl.DateTimeFormat("es-MX", { weekday: "short", timeZone: "UTC" }).format(d).replace(".", "");
  const dia = new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" })
    .format(d)
    .replace(".", "");
  return { semana, dia };
}
