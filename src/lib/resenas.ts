import { z } from "zod";
import { primerNombre } from "@/lib/recordatorios";

/**
 * Barbería — «Califícanos» (reseñas en Google Maps). Lo pidió el dueño el
 * 2026-12-02, con la opción de preguntar primero del 1 al 5.
 *
 * Después de una cita marcada como «Asistió», a la siguiente hora de envío
 * (10:00 o 17:00) se le pregunta al cliente del 1 al 5. Conteste lo que
 * conteste, le llega el enlace para dejar la reseña en Google: Google prohíbe
 * pedírsela solo a los contentos («review gating»). Si califica bajo, además
 * se le avisa al dueño para que lo atienda.
 *
 * Ventana de 24 h abierta (lo normal si contestó el recordatorio) → una lista
 * con las 5 calificaciones (respuesta normal: gratis hasta 1,000 al mes, ver
 * `GRATIS_SERVICIO`). Cerrada → la plantilla aprobada; sin
 * plantilla no se manda.
 *
 * Aquí viven las reglas puras (sin base ni red) para poder probarlas.
 */

export const MAX_TEXTO = 600;
export const MAX_VARIABLES = 3;
/** Calificación que se considera baja: se le avisa al dueño. */
export const CALIFICACION_BAJA = 2;
/** Días después de la cita en que todavía se le pregunta. */
export const GRACIA_DIAS = 3;
/** Días que el cliente tiene para contestar la pregunta. */
export const DIAS_PARA_CONTESTAR = 3;
export const MIN_DIAS_ENTRE = 7;
export const MAX_DIAS_ENTRE = 365;

export const TEXTO_PREGUNTA =
  "Hola {nombre} 💈 ¡Gracias por venir! ¿Cómo te fue{barbero}? Califícanos del 1 al 5.";
export const TEXTO_BUENO =
  "¡Gracias, {nombre}! 🙌 Nos ayudas mucho si lo cuentas en Google, toma 1 minuto: {enlace}";
export const TEXTO_BAJO =
  "Gracias por decirnos, {nombre}. Lamentamos que no saliera como esperabas; el encargado te va a escribir para arreglarlo. Si quieres, también puedes dejar tu opinión en Google: {enlace}";

/** La plantilla sugerida para la ventana cerrada: {{1}} el nombre. */
export const PLANTILLA_SUGERIDA =
  "Hola {{1}} 💈 ¡Gracias por venir! ¿Cómo te fue? Califícanos del 1 al 5 contestando este mensaje con un número.";

const enlaceSchema = z
  .string()
  .trim()
  .max(500)
  .url("Pega el enlace completo, empezando con https://")
  .refine((u) => u.startsWith("https://"), "El enlace debe empezar con https://");

const telefonoSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[^\d]/g, ""))
  .refine((s) => s.length >= 10 && s.length <= 15, "Escribe el teléfono con lada (10 dígitos o más)");

export const configSchema = z
  .object({
    activo: z.boolean().default(false),
    /** El enlace «Pedir reseñas» del Perfil de Empresa de Google. */
    enlace: enlaceSchema.nullable().default(null),
    textoPregunta: z.string().trim().min(1, "Escribe la pregunta").max(MAX_TEXTO).default(TEXTO_PREGUNTA),
    textoBueno: z.string().trim().min(1, "Escribe el mensaje").max(MAX_TEXTO).default(TEXTO_BUENO),
    textoBajo: z.string().trim().min(1, "Escribe el mensaje").max(MAX_TEXTO).default(TEXTO_BAJO),
    plantillaId: z.string().trim().max(60).nullable().default(null),
    /** El valor de cada {{n}} de la plantilla. Admite {nombre} {barbero} {servicio}. */
    variables: z.array(z.string().trim().max(200)).max(MAX_VARIABLES).default(["{nombre}"]),
    /** A un mismo cliente se le pregunta como máximo una vez cada tantos días. */
    diasEntre: z.number().int().min(MIN_DIAS_ENTRE).max(MAX_DIAS_ENTRE).default(90),
    /** A quién avisarle por WhatsApp si alguien califica bajo (opcional). */
    telefonoDueno: telefonoSchema.nullable().default(null),
  })
  .refine((c) => !c.activo || Boolean(c.enlace), {
    message: "Pega tu enlace de Google para encenderlo",
    path: ["enlace"],
  })
  .refine((c) => c.textoBueno.includes("{enlace}") && c.textoBajo.includes("{enlace}"), {
    message: "Los dos mensajes de respuesta deben llevar {enlace}: Google pide que el enlace le llegue a todos",
    path: ["textoBajo"],
  });
export type ConfigResenas = z.infer<typeof configSchema>;

export const CONFIG_POR_DEFECTO: ConfigResenas = configSchema.parse({});

/* ─────────────── La calificación del cliente ─────────────── */

const PREFIJO = "agresena";

/** El id de cada fila de la lista: `agresena:<1-5>:<envío>`. */
export function idFilaResena(calificacion: number, envioId: string): string {
  return `${PREFIJO}:${calificacion}:${envioId}`;
}

export function leerFilaResena(id: string | null | undefined): { calificacion: number; envioId: string } | null {
  const m = /^agresena:([1-5]):(rsn_[a-z0-9]{1,40})$/.exec(id ?? "");
  return m ? { calificacion: Number(m[1]), envioId: m[2]! } : null;
}

/** Las 5 filas de la lista, de la mejor a la peor (título ≤24 caracteres). */
export function filasDeLista(envioId: string): { id: string; titulo: string }[] {
  return [5, 4, 3, 2, 1].map((n) => ({ id: idFilaResena(n, envioId), titulo: `${"⭐".repeat(n)} ${n}` }));
}

/**
 * Lo que escribió el cliente, si es SOLO una calificación: «5», «4 estrellas»,
 * «3/5», «⭐⭐⭐⭐». Cualquier otra cosa (una frase, una pregunta) no lo es, y la
 * atiende el agente como siempre.
 */
export function leerCalificacion(texto: string | null | undefined): number | null {
  const t = (texto ?? "").trim().toLowerCase().replace(/[.!¡]+$/g, "").trim();
  if (!t) return null;
  const estrellas = t.replace(/️/g, "");
  if (/^(⭐|★|🌟)+$/u.test(estrellas)) {
    const n = [...estrellas].length;
    return n >= 1 && n <= 5 ? n : null;
  }
  const m = /^(?:(?:⭐|★|🌟)+\s*)?([1-5])(?:\s*(?:\/\s*5|de\s*5|estrellas?|⭐|★|🌟)+)?$/u.exec(estrellas);
  return m ? Number(m[1]) : null;
}

export function esBaja(calificacion: number): boolean {
  return calificacion <= CALIFICACION_BAJA;
}

/** ¿Ya se le preguntó a este cliente hace menos de `diasEntre` días? */
export function preguntadoHacePoco(ultima: Date | null, ahora: Date, diasEntre: number): boolean {
  return ultima !== null && ahora.getTime() - ultima.getTime() < diasEntre * 86_400_000;
}

/* ─────────────── Los textos ─────────────── */

export type ValoresResena = {
  nombre: string;
  enlace?: string | null;
  barbero?: string | null;
  servicio?: string | null;
};

function rellenar(s: string, v: ValoresResena, conPalabra: boolean): string {
  return s
    .replace(/\{nombre\}/g, v.nombre)
    .replace(/\{enlace\}/g, v.enlace ?? "")
    .replace(/\{barbero\}/g, v.barbero ? (conPalabra ? ` con ${v.barbero}` : v.barbero) : "")
    .replace(/\{servicio\}/g, v.servicio ? (conPalabra ? ` de ${v.servicio}` : v.servicio) : "");
}

/** El texto del dueño, con {barbero} → «con Toño». */
export function armarTexto(plantilla: string, v: ValoresResena): string {
  return rellenar(plantilla, v, true)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([,.!?])/g, "$1")
    .trim();
}

/** Los valores de la plantilla de Meta; ninguno queda vacío (Meta lo rechaza). */
export function armarVariables(variables: readonly string[], v: ValoresResena): string[] {
  return variables.map((x) => rellenar(x, v, false).replace(/\s+/g, " ").trim() || "👋");
}

/** Cómo queda la pregunta en el hilo de la bandeja (la bandeja no dibuja la lista). */
export function textoEnHilo(pregunta: string): string {
  return `${pregunta}\n\n[Calificar: ⭐ 1 a 5]`;
}

/** El aviso al dueño cuando alguien califica bajo. */
export function textoAvisoBajo(input: { contacto: string; calificacion: number; barbero?: string | null; enlace: string }): string {
  const con = input.barbero ? ` (con ${input.barbero})` : "";
  return `⭐ Calificación baja: ${input.contacto || "Un cliente"} calificó ${input.calificacion} de 5 su visita${con}. Escríbele para arreglarlo: ${input.enlace}`;
}

export { primerNombre };

export type EnvioResenaDto = {
  id: string;
  contacto: string;
  cita: string;
  estado: "enviando" | "enviado" | "omitido" | "fallido";
  detalle: string | null;
  calificacion: number | null;
  creadoEn: string;
};

export type ResumenResenas = {
  preguntadas: number;
  contestadas: number;
  promedio: number | null;
  bajas: number;
};
