/**
 * Barbería — Clientes frecuentes: lo puro (sin base ni red).
 *
 * De las visitas de un cliente (citas realizadas) sale su perfil: cuántas
 * veces vino, cuánto ha dejado (aproximado), con quién se corta, cada cuánto viene y si ya
 * le toca volver. Con eso el dueño sabe a quién cuidar y a quién escribirle.
 */

const DIA_MS = 86_400_000;

/** Sin historial suficiente se asume que un cliente vuelve cada 4 semanas. */
export const RITMO_POR_DEFECTO_DIAS = 28;
/** Desde cuántas visitas (en el último año) un cliente es «frecuente». */
export const VISITAS_FRECUENTE = 4;
/** Días de gracia después de su ritmo antes de decir que «ya le toca». */
export const GRACIA_DIAS = 3;
/** «Le toca pronto»: su siguiente corte cae en estos días (y no tiene cita). */
export const PRONTO_DIAS = 7;

export type Visita = {
  en: Date;
  barbero: string | null;
  servicio: string | null;
  /** El precio de lista del servicio; null si la cita no tiene servicio. */
  precioCents: number | null;
};

export type EstadoCliente = "agendado" | "nuevo" | "al_dia" | "pronto" | "le_toca" | "perdido";

export const ESTADO_TEXTO: Record<EstadoCliente, string> = {
  agendado: "Ya tiene cita",
  nuevo: "Nuevo",
  al_dia: "Al día",
  pronto: "Le toca pronto",
  le_toca: "Ya le toca",
  perdido: "Se está perdiendo",
};

export type PerfilCliente = {
  visitas: number;
  primeraVisita: string;
  ultimaVisita: string;
  diasDesdeUltima: number;
  /** Cada cuántos días viene (mediana entre visitas); null con una sola visita. */
  cadaDias: number | null;
  /** Cuándo se esperaría que vuelva. */
  vuelveHacia: string;
  estado: EstadoCliente;
  frecuente: boolean;
  /**
   * Aproximado: la suma del precio de lista de las visitas que tienen servicio.
   * null si ninguna lo tiene (no se sabe; no es lo mismo que $0).
   */
  gastoCents: number | null;
  barberoFavorito: string | null;
  servicioFavorito: string | null;
  proximaCita: string | null;
};

function mediana(nums: number[]): number {
  const o = [...nums].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m]! : (o[m - 1]! + o[m]!) / 2;
}

/** El que más se repite (en empate, el más reciente). */
function favorito(valores: (string | null)[]): string | null {
  const cuenta = new Map<string, number>();
  let mejor: string | null = null;
  let max = 0;
  // De la más reciente a la más vieja: en empate gana la reciente.
  for (const v of [...valores].reverse()) {
    if (!v) continue;
    const n = (cuenta.get(v) ?? 0) + 1;
    cuenta.set(v, n);
    if (n > max) {
      max = n;
      mejor = v;
    }
  }
  return mejor;
}

export function perfilCliente(
  visitasIn: readonly Visita[],
  ahora: Date,
  proximaCita: Date | null = null,
  visitasAnio?: number,
  /**
   * Barbería — su tiempo, ya decidido con la regla de «Vuelve por tu corte»
   * (lo que dijo el cliente, o sus visitas, o el general). Sin él, el de antes.
   */
  ritmoDias?: number | null
): PerfilCliente | null {
  if (visitasIn.length === 0) return null;
  const visitas = [...visitasIn].sort((a, b) => a.en.getTime() - b.en.getTime());
  const primera = visitas[0]!.en;
  const ultima = visitas[visitas.length - 1]!.en;

  const intervalos: number[] = [];
  for (let i = 1; i < visitas.length; i++) {
    const d = (visitas[i]!.en.getTime() - visitas[i - 1]!.en.getTime()) / DIA_MS;
    // Dos servicios el mismo día (corte y luego barba) no son dos visitas distintas para el ritmo.
    if (d >= 1) intervalos.push(d);
  }
  const cadaDias = intervalos.length > 0 ? Math.round(mediana(intervalos)) : null;
  const ritmo = ritmoDias ?? cadaDias ?? RITMO_POR_DEFECTO_DIAS;
  const diasDesdeUltima = Math.max(0, Math.floor((ahora.getTime() - ultima.getTime()) / DIA_MS));

  let estado: EstadoCliente;
  if (proximaCita && proximaCita.getTime() > ahora.getTime()) estado = "agendado";
  else if (diasDesdeUltima > 2 * ritmo + GRACIA_DIAS) estado = "perdido";
  else if (diasDesdeUltima > ritmo + GRACIA_DIAS) estado = "le_toca";
  else if (diasDesdeUltima >= ritmo - PRONTO_DIAS) estado = "pronto";
  else if (visitas.length === 1) estado = "nuevo";
  else estado = "al_dia";

  let gastoCents: number | null = null;
  for (const v of visitas) {
    if (v.precioCents !== null) gastoCents = (gastoCents ?? 0) + v.precioCents;
  }

  return {
    visitas: visitas.length,
    primeraVisita: primera.toISOString(),
    ultimaVisita: ultima.toISOString(),
    diasDesdeUltima,
    cadaDias,
    vuelveHacia: new Date(ultima.getTime() + ritmo * DIA_MS).toISOString(),
    estado,
    frecuente: (visitasAnio ?? visitas.length) >= VISITAS_FRECUENTE,
    gastoCents,
    barberoFavorito: favorito(visitas.map((v) => v.barbero)),
    servicioFavorito: favorito(visitas.map((v) => v.servicio)),
    proximaCita: proximaCita && proximaCita.getTime() > ahora.getTime() ? proximaCita.toISOString() : null,
  };
}

/** «hoy», «ayer», «hace 5 días», «hace 3 semanas», «hace 2 meses». */
export function haceTexto(dias: number): string {
  if (dias <= 0) return "hoy";
  if (dias === 1) return "ayer";
  if (dias < 14) return `hace ${dias} días`;
  if (dias < 60) return `hace ${Math.round(dias / 7)} semanas`;
  return `hace ${Math.round(dias / 30)} meses`;
}

/** «cada 3 semanas», «cada 10 días», «cada 2 meses». */
export function ritmoTexto(cadaDias: number | null): string {
  if (cadaDias === null) return "—";
  if (cadaDias < 12) return `cada ${cadaDias} días`;
  if (cadaDias < 56) {
    const s = Math.round(cadaDias / 7);
    return s === 1 ? "cada semana" : `cada ${s} semanas`;
  }
  const m = Math.round(cadaDias / 30);
  return m === 1 ? "cada mes" : `cada ${m} meses`;
}

export type FrecuenteDto = PerfilCliente & {
  contactId: string;
  nombre: string;
  telefono: string | null;
};

export type FiltroFrecuentes = "todos" | "frecuentes" | "pronto" | "le_toca" | "perdido" | "nuevo";

const gasto = (c: FrecuenteDto): number => c.gastoCents ?? 0;

/** Orden de la lista: primero a quién conviene escribirle, luego los mejores clientes. */
export function ordenar(lista: FrecuenteDto[], filtro: FiltroFrecuentes): FrecuenteDto[] {
  const f =
    filtro === "todos"
      ? lista
      : filtro === "frecuentes"
        ? lista.filter((c) => c.frecuente)
        : lista.filter((c) => c.estado === filtro);
  return [...f].sort((a, b) => {
    if (filtro === "le_toca" || filtro === "perdido") return gasto(b) - gasto(a) || b.visitas - a.visitas;
    if (filtro === "nuevo") return a.diasDesdeUltima - b.diasDesdeUltima;
    // Les toca pronto: primero a quien le toca antes.
    if (filtro === "pronto") return a.vuelveHacia.localeCompare(b.vuelveHacia);
    return b.visitas - a.visitas || gasto(b) - gasto(a);
  });
}

export function totales(lista: readonly FrecuenteDto[]) {
  return {
    clientes: lista.length,
    frecuentes: lista.filter((c) => c.frecuente).length,
    pronto: lista.filter((c) => c.estado === "pronto").length,
    leToca: lista.filter((c) => c.estado === "le_toca").length,
    perdidos: lista.filter((c) => c.estado === "perdido").length,
    nuevos: lista.filter((c) => c.estado === "nuevo").length,
  };
}
