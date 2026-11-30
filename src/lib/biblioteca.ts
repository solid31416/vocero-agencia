import { z } from "zod";

/**
 * Módulo de la agencia (Treviño AI) — Biblioteca de ejemplos por giro.
 *
 * Adaptada de la Biblioteca de Domos. Allá el agente elige un archivo de la
 * lista; aquí solo dice el giro del cliente y el CRM elige el ejemplo: el de
 * ese giro o, si no hay, el general. Puro y sin servidor: lo usan la API, la
 * pantalla de Ajustes y las pruebas.
 *
 * Los límites son los de WhatsApp para enviar (foto 5 MB, video 16 MB).
 */

export const FORMATOS_EJEMPLO = ["imagen", "video"] as const;
export type FormatoEjemplo = (typeof FORMATOS_EJEMPLO)[number];

const MB = 1024 * 1024;

const MIMES: Record<string, { formato: FormatoEjemplo; maxBytes: number; etiqueta: string }> = {
  "image/jpeg": { formato: "imagen", maxBytes: 5 * MB, etiqueta: "5 MB" },
  "image/png": { formato: "imagen", maxBytes: 5 * MB, etiqueta: "5 MB" },
  "video/mp4": { formato: "video", maxBytes: 16 * MB, etiqueta: "16 MB" },
};

/** Lo que acepta el selector de archivos de la pantalla. */
export const ACEPTA = ".jpg,.jpeg,.png,.mp4,image/jpeg,image/png,video/mp4";

/** El ejemplo para cualquier negocio que no tenga uno de su giro. */
export const GIRO_GENERAL = "General";

/** Sugerencias de la pantalla; se puede escribir otro. */
export const GIROS_SUGERIDOS = [
  "Restaurantes y cafeterías",
  "Clínicas y consultorios",
  "Tiendas y comercios",
  "Servicios a domicilio",
  "Inmobiliarias",
  "Escuelas y academias",
  "Agencias y despachos",
  "Barberías y estéticas",
  GIRO_GENERAL,
] as const;

export const MAX_TITULO = 80;
export const MAX_GIRO = 60;
/** Cuántos ejemplos puede tener la biblioteca de un negocio. */
export const MAX_ARCHIVOS = 60;
/** Lo más que se lee de una subida: un video más lo que pesa el formulario. */
export const MAX_BYTES_SUBIDA = 17 * MB;
/** Cuántos ejemplos puede mandar el agente en una conversación en 24 horas. */
export const MAX_ENVIOS_POR_DIA = 4;
/** La primera vez y un reenvío, si el cliente lo pide. */
export const MAX_VECES_POR_ARCHIVO = 2;
const DIA_MS = 24 * 60 * 60 * 1000;

export type EjemploDto = {
  id: string;
  titulo: string;
  giro: string;
  formato: FormatoEjemplo;
  nombreArchivo: string;
  tamano: number;
  activo: boolean;
  envios: number;
};

/** Lo que recibe el agente en el contexto del turno. */
export type BibliotecaParaAgente = {
  giros: string[];
  formatos: FormatoEjemplo[];
  /** Títulos de lo que ya se le mandó en esta conversación. */
  enviados: string[];
};

export type EnvioPrevio = { archivoId: string; enviadoEn: Date };

const titulo = z
  .string()
  .trim()
  .min(1, "Ponle un título")
  .max(MAX_TITULO, `El título es de máximo ${MAX_TITULO} caracteres`);
const giro = z
  .string()
  .transform((v) => v.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(1, "Elige el tipo de negocio")
      .max(MAX_GIRO, `El tipo de negocio es de máximo ${MAX_GIRO} caracteres`)
  );

export const metaSchema = z.object({ titulo, giro });
export const cambioSchema = z.object({
  titulo: titulo.optional(),
  giro: giro.optional(),
  activo: z.boolean().optional(),
});

/** «Barberías y Estéticas» y «barberias y esteticas» son el mismo giro. */
export function claveGiro(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * El tipo real del archivo por sus primeros bytes. No se confía en lo que
 * dice el navegador: un archivo renombrado a .jpg no es una foto.
 */
export function detectarMime(data: Uint8Array): string | null {
  const empieza = (...bytes: number[]) =>
    data.length >= bytes.length && bytes.every((b, i) => data[i] === b);
  if (empieza(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (empieza(0xff, 0xd8, 0xff)) return "image/jpeg";
  // MP4 (y MOV, que WhatsApp no acepta): «ftyp» en el byte 4.
  if (data.length >= 12 && String.fromCharCode(...data.subarray(4, 8)) === "ftyp") {
    return String.fromCharCode(...data.subarray(8, 12)) === "qt  " ? "video/quicktime" : "video/mp4";
  }
  return null;
}

/** Qué tiene de malo el archivo, en palabras del dueño; null si sirve. */
export function problemaDelArchivo(mime: string | null, tamano: number): string | null {
  if (mime === "video/quicktime") {
    return "Ese video es .MOV (de iPhone). WhatsApp solo acepta MP4: conviértelo y vuelve a subirlo.";
  }
  const tipo = mime ? MIMES[mime] : undefined;
  if (!tipo) return "Sube una imagen JPG o PNG, o un video MP4.";
  if (tamano <= 0) return "El archivo está vacío.";
  if (tamano > tipo.maxBytes) {
    const que = tipo.formato === "imagen" ? "La imagen" : "El video";
    return `${que} pesa ${pesoLegible(tamano)}; el máximo es ${tipo.etiqueta}.`;
  }
  return null;
}

export function formatoDe(mime: string): FormatoEjemplo {
  return MIMES[mime]?.formato ?? "imagen";
}

export function pesoLegible(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

type Elegible = Pick<EjemploDto, "id" | "titulo" | "giro" | "formato" | "activo">;

/** Los giros y formatos que hay para mandar; null si no hay ninguno activo. */
export function paraElAgente(
  archivos: readonly Elegible[],
  previos: readonly EnvioPrevio[]
): BibliotecaParaAgente | null {
  const activos = archivos.filter((a) => a.activo);
  if (activos.length === 0) return null;
  const giros = new Map<string, string>();
  for (const a of activos) if (!giros.has(claveGiro(a.giro))) giros.set(claveGiro(a.giro), a.giro);
  const mandados = new Set(previos.map((p) => p.archivoId));
  return {
    giros: [...giros.values()].sort((a, b) => a.localeCompare(b, "es")),
    formatos: FORMATOS_EJEMPLO.filter((f) => activos.some((a) => a.formato === f)),
    enviados: archivos.filter((a) => mandados.has(a.id)).map((a) => a.titulo),
  };
}

export type Eleccion<T> =
  | { ok: true; archivo: T; general: boolean }
  | { ok: false; codigo: "sin_ejemplo" | "ya_enviado" | "limite"; detalle: string };

/**
 * Qué ejemplo sale: uno activo del giro y formato pedidos o, si no hay, el
 * general. Uno que ya se mandó solo vuelve a salir si el cliente lo pidió.
 */
export function elegirEjemplo<T extends Elegible>(
  archivos: readonly T[],
  previos: readonly EnvioPrevio[],
  pedido: { giro: string; formato: FormatoEjemplo; reenviar: boolean },
  ahora: Date = new Date()
): Eleccion<T> {
  const delFormato = archivos.filter((a) => a.activo && a.formato === pedido.formato);
  const de = (g: string) => delFormato.filter((a) => claveGiro(a.giro) === claveGiro(g));
  const propios = de(pedido.giro);
  const opciones = propios.length > 0 ? propios : de(GIRO_GENERAL);
  if (opciones.length === 0) {
    return {
      ok: false,
      codigo: "sin_ejemplo",
      detalle: `No hay ${pedido.formato} de ejemplo para ese negocio; no lo prometas y sigue con la conversación`,
    };
  }

  const recientes = previos.filter((p) => ahora.getTime() - p.enviadoEn.getTime() < DIA_MS);
  const limite = (): Eleccion<T> => ({
    ok: false,
    codigo: "limite",
    detalle: `Ya se le mandaron ${MAX_ENVIOS_POR_DIA} ejemplos hoy; ofrécele ver más con un asesor`,
  });
  const yaMandado = (id: string) => previos.some((p) => p.archivoId === id);
  const salida = (archivo: T): Eleccion<T> => ({
    ok: true,
    archivo,
    general: claveGiro(archivo.giro) === claveGiro(GIRO_GENERAL),
  });

  const nuevo = opciones.find((a) => !yaMandado(a.id));
  const ultimoMandado = [...previos]
    .sort((a, b) => b.enviadoEn.getTime() - a.enviadoEn.getTime())
    .map((p) => opciones.find((a) => a.id === p.archivoId))
    .find((a): a is T => a !== undefined);

  if (pedido.reenviar && ultimoMandado) {
    const veces = recientes.filter((p) => p.archivoId === ultimoMandado.id).length;
    if (veces >= MAX_VECES_POR_ARCHIVO) {
      return {
        ok: false,
        codigo: "ya_enviado",
        detalle: "Ese ejemplo ya se le reenvió hoy; dile que está arriba en el chat",
      };
    }
    return recientes.length >= MAX_ENVIOS_POR_DIA ? limite() : salida(ultimoMandado);
  }
  if (!nuevo) {
    return {
      ok: false,
      codigo: "ya_enviado",
      detalle: "Ese ejemplo ya está arriba en el chat; no lo repitas salvo que el cliente lo pida otra vez",
    };
  }
  return recientes.length >= MAX_ENVIOS_POR_DIA ? limite() : salida(nuevo);
}
