import { z } from "zod";

/**
 * Barbería — Caja y comisiones.
 *
 * Cada corte que se cobra queda como un «cobro»: cuánto, propina y cómo pagó.
 * Si viene de una cita, la cita queda como realizada y no se puede cobrar dos
 * veces. Con eso se ve el día o la semana por barbero: lo que vendió, sus
 * propinas y su comisión (un porcentaje por barbero, o el general).
 *
 * Aquí viven las reglas puras (sin base ni red) para poder probarlas.
 */

export const METODOS = ["efectivo", "tarjeta", "transferencia"] as const;
export type Metodo = (typeof METODOS)[number];
export const METODO_TEXTO: Record<Metodo, string> = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
};

/** Tope por cobro: $100,000.00. Un error de dedo no debe arruinar el corte del día. */
export const MAX_CENTAVOS = 10_000_000;

const centavos = z.number().int().min(0).max(MAX_CENTAVOS);

export const cobroSchema = z.object({
  /** La cita que se cobra; null ⇒ venta suelta (producto, corte sin cita). */
  bookingId: z.string().trim().min(1).max(60).nullable().default(null),
  barberoId: z.string().trim().min(1).max(60).nullable().default(null),
  servicioId: z.string().trim().min(1).max(60).nullable().default(null),
  concepto: z.string().trim().max(120).default(""),
  montoCents: centavos,
  propinaCents: centavos.default(0),
  metodo: z.enum(METODOS),
});
export type CobroInput = z.infer<typeof cobroSchema>;

export const configSchema = z.object({
  /** Porcentaje de la venta que se lleva el barbero si no tiene uno propio. */
  comisionPorDefecto: z.number().int().min(0).max(100).default(50),
  /** barberoId → porcentaje. */
  comisiones: z.record(z.string(), z.number().int().min(0).max(100)).default({}),
  /** La propina es toda del barbero (lo normal); si no, entra a la caja del negocio. */
  propinaAlBarbero: z.boolean().default(true),
});
export type ConfigCaja = z.infer<typeof configSchema>;
export const CONFIG_POR_DEFECTO: ConfigCaja = configSchema.parse({});

export type CobroDto = {
  id: string;
  bookingId: string | null;
  barberoId: string | null;
  barbero: string | null;
  servicio: string | null;
  concepto: string;
  contacto: string | null;
  montoCents: number;
  propinaCents: number;
  metodo: Metodo;
  cobradoEn: string;
};

export type PorCobrarDto = {
  bookingId: string;
  scheduledAt: string;
  contacto: string | null;
  barberoId: string | null;
  barbero: string | null;
  servicioId: string | null;
  servicio: string | null;
  /** El precio del servicio, para proponerlo al cobrar. */
  precioCents: number | null;
};

export type FilaBarbero = {
  barberoId: string | null;
  nombre: string;
  cobros: number;
  ventasCents: number;
  propinasCents: number;
  porcentaje: number;
  /** Lo que se le paga: su porcentaje de la venta (+ propinas si son suyas). */
  pagarCents: number;
  /** Lo que queda para el negocio. */
  negocioCents: number;
};

export type ResumenCaja = {
  barberos: FilaBarbero[];
  totalCents: number;
  ventasCents: number;
  propinasCents: number;
  cobros: number;
  porMetodo: Record<Metodo, number>;
  pagarCents: number;
  negocioCents: number;
};

export function porcentajeDe(config: ConfigCaja, barberoId: string | null): number {
  if (!barberoId) return 0; // venta sin barbero: toda del negocio
  return config.comisiones[barberoId] ?? config.comisionPorDefecto;
}

/** La comisión de una venta, redondeada al centavo. */
export function comision(ventaCents: number, porcentaje: number): number {
  return Math.round((ventaCents * porcentaje) / 100);
}

/**
 * El corte del periodo: por barbero (en el orden de `barberos`, y «Sin
 * barbero» al final si hubo ventas sueltas) y los totales.
 */
export function resumir(
  cobros: readonly Pick<CobroDto, "barberoId" | "montoCents" | "propinaCents" | "metodo">[],
  barberos: readonly { id: string; name: string }[],
  config: ConfigCaja
): ResumenCaja {
  const filas = new Map<string | null, FilaBarbero>();
  const nueva = (barberoId: string | null, nombre: string): FilaBarbero => ({
    barberoId,
    nombre,
    cobros: 0,
    ventasCents: 0,
    propinasCents: 0,
    porcentaje: porcentajeDe(config, barberoId),
    pagarCents: 0,
    negocioCents: 0,
  });
  for (const b of barberos) filas.set(b.id, nueva(b.id, b.name));

  const porMetodo: Record<Metodo, number> = { efectivo: 0, tarjeta: 0, transferencia: 0 };
  for (const c of cobros) {
    const llave = c.barberoId && filas.has(c.barberoId) ? c.barberoId : null;
    if (!filas.has(llave)) filas.set(llave, nueva(null, "Sin barbero"));
    const f = filas.get(llave)!;
    f.cobros += 1;
    f.ventasCents += c.montoCents;
    f.propinasCents += c.propinaCents;
    porMetodo[c.metodo] += c.montoCents + c.propinaCents;
  }

  const lista = [...filas.values()];
  for (const f of lista) {
    const deVenta = comision(f.ventasCents, f.porcentaje);
    const propina = config.propinaAlBarbero && f.barberoId ? f.propinasCents : 0;
    f.pagarCents = deVenta + propina;
    f.negocioCents = f.ventasCents + f.propinasCents - f.pagarCents;
  }
  // «Sin barbero» al final; los barberos sin movimiento también salen (en 0).
  lista.sort((a, b) => Number(a.barberoId === null) - Number(b.barberoId === null));

  const suma = (k: keyof Pick<FilaBarbero, "ventasCents" | "propinasCents" | "pagarCents" | "negocioCents" | "cobros">) =>
    lista.reduce((t, f) => t + f[k], 0);
  return {
    barberos: lista,
    ventasCents: suma("ventasCents"),
    propinasCents: suma("propinasCents"),
    totalCents: suma("ventasCents") + suma("propinasCents"),
    cobros: suma("cobros"),
    porMetodo,
    pagarCents: suma("pagarCents"),
    negocioCents: suma("negocioCents"),
  };
}

/** El lunes de la semana de `diaISO` (AAAA-MM-DD), en calendario. */
export function lunesDe(diaISO: string): string {
  const d = new Date(`${diaISO}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // lunes = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

/** «$1,250» o «$1,250.50»: sin centavos cuando no hay. */
export function pesos(cents: number): string {
  const decimales = cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(cents / 100);
}
