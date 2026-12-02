import { z } from "zod";
import { primerNombre } from "@/lib/recordatorios";
import { wallClock } from "@/lib/time/calendar";

/**
 * Barbería — «Vuelve por tu corte».
 *
 * A las N semanas de su ÚLTIMO corte, al cliente se le escribe solo para que
 * aparte su siguiente lugar. La cuenta se ancla a su última cita marcada como
 * realizada (una que nadie cerró no se sabe si fue corte): si vuelve a
 * cortarse, el ancla cambia sola y el aviso se rearma para el corte nuevo.
 *
 * Nunca a quien ya tiene una cita por venir: ese ya regresó.
 *
 * Como casi siempre pasaron más de 24 h desde su último mensaje, WhatsApp
 * solo deja mandar una plantilla aprobada por Meta; si la ventana está
 * abierta, sale el texto del dueño.
 *
 * Aquí viven las reglas puras (sin base ni red) para poder probarlas.
 */

export const MIN_SEMANAS = 1;
export const MAX_SEMANAS = 26;
export const MAX_TEXTO = 600;
export const MAX_VARIABLES = 4;
/**
 * Si el aviso se pasó por más de esto (el revisor estuvo apagado, o el módulo
 * se encendió con clientes de hace meses), ya no sale: llegaría a destiempo.
 */
export const GRACIA_DIAS = 7;

const DIA_MS = 86_400_000;

/**
 * Barbería — los avisos salen dos veces al día, a horas fijas del negocio (lo
 * pidió el dueño, 2026-12-02): lo que toque antes de las 10 sale a las 10, y
 * lo de después, a las 17. El revisor pasa cada 15 minutos, pero solo manda
 * dentro de esa hora; si el servidor se reinició justo a las 10, la pasada de
 * las 10:15 lo manda igual.
 */
export const HORAS_DE_ENVIO = [10, 17] as const;

/** ¿Es hora de escribirle a un cliente? De 10:00 a 10:59 y de 17:00 a 17:59, en la zona del negocio. */
export function esHoraDeEscribir(ahora: Date, zona: string): boolean {
  const { minutes } = wallClock(ahora, zona);
  return HORAS_DE_ENVIO.some((h) => minutes >= h * 60 && minutes < (h + 1) * 60);
}

export const TEXTO_POR_DEFECTO =
  "Hola {nombre} 💈 ya van {semanas} semanas de tu último corte{barbero}. ¿Te apartamos lugar? Contesta este mensaje y te damos horario.";

/** La plantilla sugerida para la ventana cerrada (categoría Marketing). */
export const PLANTILLA_SUGERIDA =
  "Hola {{1}} 💈 ya van {{2}} semanas de tu último corte. ¿Te apartamos lugar? Contesta este mensaje y te damos horario.";

export const configSchema = z.object({
  activo: z.boolean().default(false),
  semanas: z.number().int().min(MIN_SEMANAS).max(MAX_SEMANAS).default(3),
  texto: z.string().trim().min(1, "Escribe el mensaje").max(MAX_TEXTO).default(TEXTO_POR_DEFECTO),
  plantillaId: z.string().trim().max(60).nullable().default(null),
  /** El valor de cada {{n}} de la plantilla, en orden. Admite {nombre} {semanas} {barbero} {servicio}. */
  variables: z
    .array(z.string().trim().max(200))
    .max(MAX_VARIABLES)
    .default(["{nombre}", "{semanas}"]),
});
export type ConfigVuelve = z.infer<typeof configSchema>;

export const CONFIG_POR_DEFECTO: ConfigVuelve = configSchema.parse({});

export type ValoresVuelve = {
  nombre: string;
  semanas: number;
  barbero?: string | null;
  servicio?: string | null;
};

/**
 * Barbería — cada cuánto se corta cada cliente, en su ficha. Las guarda el
 * agente cuando el cliente lo dice (en semanas), o el dueño a mano.
 */
export const FICHA_CABELLO = "cabello_cada_semanas";
export const FICHA_BARBA = "barba_cada_semanas";
/** Visitas mínimas para aprender su ritmo (dos intervalos, no uno suelto). */
export const VISITAS_PARA_APRENDER = 3;

export type FuenteSemanas = "cliente" | "visitas" | "general";

function semanasDe(valor: unknown): number | null {
  const n = typeof valor === "number" ? valor : typeof valor === "string" ? Number(valor.trim()) : NaN;
  if (!Number.isFinite(n)) return null;
  const s = Math.round(n);
  return s >= MIN_SEMANAS && s <= MAX_SEMANAS ? s : null;
}

/**
 * A las cuántas semanas le escribimos a ESTE cliente:
 * 1. Lo que él dijo (ficha): cabello o barba; si dijo los dos, lo que llegue antes.
 * 2. Si no, lo que se aprende de sus visitas (la mediana entre visitas, con 3 o más).
 * 3. Si no, las semanas generales de Ajustes.
 */
export function semanasDelCliente(
  ficha: Record<string, unknown> | null | undefined,
  visitas: readonly Date[],
  general: number
): { semanas: number; fuente: FuenteSemanas } {
  const dichas = [FICHA_CABELLO, FICHA_BARBA]
    .map((k) => semanasDe(ficha?.[k]))
    .filter((s): s is number => s !== null);
  if (dichas.length) return { semanas: Math.min(...dichas), fuente: "cliente" };

  const fechas = [...visitas].map((d) => d.getTime()).sort((a, b) => a - b);
  const intervalos: number[] = [];
  for (let i = 1; i < fechas.length; i++) {
    const dias = (fechas[i]! - fechas[i - 1]!) / DIA_MS;
    // Corte y barba el mismo día son una sola visita.
    if (dias >= 1) intervalos.push(dias);
  }
  if (intervalos.length >= VISITAS_PARA_APRENDER - 1) {
    const o = intervalos.sort((a, b) => a - b);
    const m = Math.floor(o.length / 2);
    const mediana = o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
    const s = Math.min(MAX_SEMANAS, Math.max(MIN_SEMANAS, Math.round(mediana / 7)));
    return { semanas: s, fuente: "visitas" };
  }
  return { semanas: general, fuente: "general" };
}

/** Cuándo le toca volver a quien se cortó en `ultimoCorte`. */
export function vence(ultimoCorte: Date, semanas: number): Date {
  return new Date(ultimoCorte.getTime() + semanas * 7 * DIA_MS);
}

/**
 * ¿Le escribimos AHORA? Solo si ya pasó su plazo (y no hace tanto que el aviso
 * llegue a destiempo), no tiene otra cita por venir y no se le escribió ya por
 * ese mismo corte.
 */
export function tocaVolver(
  ahora: Date,
  ultimoCorte: Date,
  semanas: number,
  opts: { citaPorVenir: boolean; yaSeLeEscribio: boolean },
  graciaDias = GRACIA_DIAS
): boolean {
  if (opts.citaPorVenir || opts.yaSeLeEscribio) return false;
  const t = vence(ultimoCorte, semanas).getTime();
  const n = ahora.getTime();
  return n >= t && n - t <= graciaDias * DIA_MS;
}

/** El rango de «último corte» que hoy cae en su plazo (para la consulta). */
export function rangoDeCortes(ahora: Date, semanas: number, graciaDias = GRACIA_DIAS): { desde: Date; hasta: Date } {
  const hasta = new Date(ahora.getTime() - semanas * 7 * DIA_MS);
  return { desde: new Date(hasta.getTime() - graciaDias * DIA_MS), hasta };
}

function rellenar(s: string, v: ValoresVuelve, conPalabra: boolean): string {
  return s
    .replace(/\{nombre\}/g, v.nombre)
    .replace(/\{semanas\}/g, String(v.semanas))
    .replace(/\{barbero\}/g, v.barbero ? (conPalabra ? ` con ${v.barbero}` : v.barbero) : "")
    .replace(/\{servicio\}/g, v.servicio ? (conPalabra ? ` de ${v.servicio}` : v.servicio) : "");
}

/** El texto del dueño, con {barbero} → «con Toño» y {servicio} → «de Corte». */
export function armarTexto(plantilla: string, v: ValoresVuelve): string {
  return rellenar(plantilla, v, true)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,.!?])/g, "$1")
    .trim();
}

/** Los valores de la plantilla de Meta; ninguno queda vacío (Meta lo rechaza). */
export function armarVariables(variables: readonly string[], v: ValoresVuelve): string[] {
  return variables.map((x) => rellenar(x, v, false).replace(/\s+/g, " ").trim() || "👋");
}

export { primerNombre };

export type EnvioVuelveDto = {
  id: string;
  contacto: string;
  corte: string;
  estado: "enviando" | "enviado" | "omitido" | "fallido";
  detalle: string | null;
  creadoEn: string;
};
