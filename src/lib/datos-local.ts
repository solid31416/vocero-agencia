import { z } from "zod";

/**
 * Barbería — los datos del local que más preguntan los clientes: dónde está,
 * cómo se paga, dónde estacionarse y las reglas. Todo es opcional. El dueño
 * los llena en el asistente o en Ajustes → Datos del local, y el agente los
 * recibe con su conocimiento.
 *
 * Puro y sin servidor: lo usan la pantalla, la ruta y el texto del agente.
 */

export const FORMAS_PAGO = ["efectivo", "tarjeta", "transferencia"] as const;
export type FormaPago = (typeof FORMAS_PAGO)[number];

export const ETIQUETA_PAGO: Record<FormaPago, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
};

/** Lo más largo que acepta cada campo: también lo usan los inputs. */
export const MAX_LOCAL = { direccion: 300, mapa: 500, estacionamiento: 300, reglas: 800, otros: 800 } as const;

const texto = (max: number, campo: string) =>
  z.string().trim().max(max, `${campo}: máximo ${max} caracteres`);

function esLinkSeguro(v: string): boolean {
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}

export const datosLocalSchema = z.object({
  direccion: texto(MAX_LOCAL.direccion, "Dirección"),
  mapa: texto(MAX_LOCAL.mapa, "Link del mapa").refine((v) => v === "" || esLinkSeguro(v), {
    message: "El link del mapa debe empezar con https://",
  }),
  formasPago: z
    .array(z.enum(FORMAS_PAGO))
    .max(FORMAS_PAGO.length)
    // Siempre en el mismo orden y sin repetir.
    .transform((elegidas) => FORMAS_PAGO.filter((f) => elegidas.includes(f))),
  estacionamiento: texto(MAX_LOCAL.estacionamiento, "Estacionamiento"),
  reglas: texto(MAX_LOCAL.reglas, "Reglas"),
  otros: texto(MAX_LOCAL.otros, "Otros datos"),
});

export type DatosLocal = z.infer<typeof datosLocalSchema>;

export const DATOS_LOCAL_VACIOS: DatosLocal = {
  direccion: "",
  mapa: "",
  formasPago: [],
  estacionamiento: "",
  reglas: "",
  otros: "",
};

/** ¿El dueño llenó al menos un dato? */
export function tieneDatosLocal(d: DatosLocal): boolean {
  return d.formasPago.length > 0 || [d.direccion, d.mapa, d.estacionamiento, d.reglas, d.otros].some((t) => t.trim());
}

/**
 * Los datos como texto para el agente, o null si no hay ninguno. Solo salen
 * los que el dueño llenó: un campo vacío no significa «no hay».
 */
export function textoDeLocal(d: DatosLocal): string | null {
  if (!tieneDatosLocal(d)) return null;
  const renglones: [string, string][] = [
    ["Dirección", d.direccion],
    ["Mapa", d.mapa],
    ["Formas de pago que acepta (solo estas)", d.formasPago.map((f) => ETIQUETA_PAGO[f].toLowerCase()).join(", ")],
    ["Estacionamiento", d.estacionamiento],
    ["Reglas", d.reglas],
    ["Otros datos", d.otros],
  ];
  return [
    "Datos del local (datos reales; si falta alguno, no lo inventes: ofrece preguntarle al equipo):",
    ...renglones.filter(([, v]) => v.trim()).map(([k, v]) => `- ${k}: ${v.trim()}`),
  ].join("\n");
}
