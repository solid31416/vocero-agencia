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

/** Nadie quiere publicidad de madrugada: solo sale entre estas horas del negocio. */
export const DESDE_LAS = 10;
export const HASTA_LAS = 20;

/** ¿Es hora de escribirle a un cliente? De 10:00 a 19:59, en la zona del negocio. */
export function esHoraDeEscribir(ahora: Date, zona: string): boolean {
  const { minutes } = wallClock(ahora, zona);
  return minutes >= DESDE_LAS * 60 && minutes < HASTA_LAS * 60;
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
