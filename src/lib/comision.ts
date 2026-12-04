import { z } from "zod";
import { esPowerUser } from "@/lib/auth/roles";

/**
 * Barbería (2026-12-03) — «Comisión por agendar».
 *
 * El dueño de la agencia cobra un monto fijo en pesos por cada cita que
 * Peter (el agente) aparta por WhatsApp, sin importar si el cliente asistió.
 * Solo el power user la ve siempre y cambia el monto. El administrador (dueño
 * de la barbería) la ve y baja el PDF solo si el power user se lo enciende
 * (2026-12-04, apagado por defecto).
 *
 * Qué cuenta:
 *  - citas (no bloqueos) que apartó Peter (`source = "ai"`), nunca de prueba;
 *  - por el día en que se APARTÓ (no el de la cita), en la zona de la barbería;
 *  - asistió, no asistió o sigue agendada: cuenta igual;
 *  - las canceladas NO cuentan (se muestran aparte para que se vea por qué).
 */

/** Tope del monto por cita, en pesos (evita un cero de más por error). */
export const MAX_PESOS_POR_CITA = 10_000;

export const comisionSchema = z
  .object({
    pesosPorCita: z
      .number()
      .min(0, "No puede ser negativo")
      .max(MAX_PESOS_POR_CITA, `Máximo $${MAX_PESOS_POR_CITA.toLocaleString("es-MX")} por cita`)
      .optional(),
    /** ¿El dueño de la barbería (admin) la ve? */
    visibleAdmin: z.boolean().optional(),
  })
  .refine((b) => b.pesosPorCita !== undefined || b.visibleAdmin !== undefined, "Nada que cambiar");

/** Quién la ve: el power user siempre; el administrador, si se la encendieron. */
export function puedeVerComision(role: string | null | undefined, visibleAdmin: boolean): boolean {
  return esPowerUser(role) || (role === "admin" && visibleAdmin);
}

export const mesSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Usa el formato AAAA-MM");

/** Pesos (con centavos) a centavos enteros, sin errores de coma flotante. */
export function aCentavos(pesos: number): number {
  return Math.round(pesos * 100);
}

/** «$1,234.50» en pesos mexicanos. */
export function pesos(centavos: number): string {
  return (centavos / 100).toLocaleString("es-MX", { style: "currency", currency: "MXN" });
}

export type EstadoCita = "agendada" | "realizada" | "no_show" | "cancelada";

export const ESTADO_CITA: Record<EstadoCita, string> = {
  agendada: "Agendada",
  realizada: "Asistió",
  no_show: "No asistió",
  cancelada: "Cancelada",
};

export type CitaComision = {
  id: string;
  /** Cuándo la apartó Peter (ISO). */
  apartadaEn: string;
  /** Para cuándo es la cita (ISO). */
  citaEn: string;
  cliente: string;
  barbero: string | null;
  servicio: string | null;
  estado: EstadoCita;
};

export type ReporteComision = {
  mes: string;
  timezone: string;
  pesosPorCitaCents: number;
  /** ¿El dueño de la barbería la ve? (solo lo cambia el power user) */
  visibleAdmin: boolean;
  /** Las que cuentan (todas menos las canceladas). */
  citas: CitaComision[];
  /** Las que Peter apartó y después se cancelaron: no cuentan. */
  canceladas: number;
  totalCents: number;
  negocio: string;
  generadoEn: string;
};

/** Cuánto se cobra: citas que cuentan × monto por cita. */
export function totalComision(citasQueCuentan: number, pesosPorCitaCents: number): number {
  return citasQueCuentan * pesosPorCitaCents;
}

/** El mes anterior o siguiente de «AAAA-MM». */
export function moverMes(mes: string, delta: number): string {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** «noviembre de 2026». */
export function nombreMes(mes: string): string {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  return `${MESES[m - 1] ?? mes} de ${y}`;
}
