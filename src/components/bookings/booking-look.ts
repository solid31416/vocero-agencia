import type { CSSProperties } from "react";
import type { BookingListItem } from "@/server/agenda/queries";

/** 215 — Cómo se ve y cómo se nombra una cita, igual en las cuatro vistas. */

export type Booking = BookingListItem;

export const STATUS_LABEL: Record<Booking["status"], string> = {
  agendada: "Agendada",
  realizada: "Realizada",
  no_show: "No asistió",
  cancelada: "Cancelada",
};

/** Un bloqueo no se "agenda" ni se "cancela": está activo o se quitó. */
export function statusLabel(b: Booking): string {
  if (b.kind === "block") return b.status === "cancelada" ? "Quitado" : "Activo";
  return STATUS_LABEL[b.status];
}

/**
 * Lo que se lee en la rejilla: el cliente o, en un bloqueo, su nota.
 * Barbería: con barbero, también con quién ("Juan · Toño").
 */
export function bookingTitle(b: Booking): string {
  const con = b.barbero?.name ? ` · ${b.barbero.name}` : "";
  if (b.kind === "block") return (b.notes?.trim() || "Bloqueo") + con;
  return (b.contact?.name.trim() || "Sin cliente") + con;
}

/**
 * Color por estado, solo con tokens (regla 1 de `tailwind.config.ts`). Lo que
 * viene es relleno del acento, como un evento de Google; lo que ya pasó se
 * apaga a su tinta de estado para que la semana se lea de un vistazo.
 */
export function bookingTone(b: Booking): { box: string; dot: string } {
  if (b.status === "cancelada") {
    return {
      box: "border-dashed border-border-strong bg-subtle text-text-3 line-through",
      dot: "bg-text-4",
    };
  }
  if (b.kind === "block") {
    return { box: "booking-hatch border-border-strong text-text-2", dot: "bg-text-3" };
  }
  if (b.status === "realizada") {
    return { box: "border-success-soft bg-success-tint text-success-text", dot: "bg-success" };
  }
  if (b.status === "no_show") {
    return { box: "border-warning-soft bg-warning-tint text-warning-text", dot: "bg-warning" };
  }
  return { box: "border-transparent bg-brand text-brand-fg", dot: "bg-brand" };
}

/** Barbería — el color de cada barbero, por su id. */
export type ColoresBarbero = ReadonlyMap<string, string>;

/** Cuántos `--barbero-N` hay en globals.css; con más barberos, se repiten. */
export const COLORES_DE_BARBERO = 8;

/**
 * El color sale del lugar en la lista COMPLETA (con inactivos): un barbero
 * nuevo va al final y ninguno se borra, así que nadie cambia de color al
 * filtrar ni al desactivar a otro.
 */
export function coloresDeBarberos(barberos: readonly { id: string }[]): ColoresBarbero {
  return new Map(
    barberos.map((b, i) => [b.id, `var(--barbero-${(i % COLORES_DE_BARBERO) + 1})`])
  );
}

/**
 * Lo que el barbero pinta ENCIMA de `bookingTone`. Agendada: todo de su color.
 * Realizada, no asistió o bloqueo: el estado se sigue leyendo y el barbero va
 * en la raya. Cancelada o sin barbero: nada.
 */
export function estiloBarbero(
  b: Pick<Booking, "kind" | "status" | "barbero">,
  colores: ColoresBarbero
): { box?: CSSProperties; dot?: CSSProperties; raya?: CSSProperties } {
  const color = b.barbero && b.status !== "cancelada" ? colores.get(b.barbero.id) : undefined;
  if (!color) return {};
  const raya = { borderLeftColor: color };
  if (b.kind === "session" && b.status === "agendada") {
    return {
      box: { backgroundColor: color, color: "var(--barbero-fg)" },
      dot: { backgroundColor: color },
      raya,
    };
  }
  return { box: { borderLeft: `4px solid ${color}` }, raya };
}

/**
 * El proveedor falló al crear la reunión: la cita existe y lo único que falta
 * es el enlace, que se reintenta desde el panel. En esta edición la entrega
 * es eso —el enlace del conector—; no hay más estados que vigilar.
 */
export function canRetrySync(b: Booking): boolean {
  return b.linkPending && b.status !== "cancelada";
}

/** Aviso pequeño en la rejilla: la cita quedó sin enlace de la reunión. */
export function hasDeliveryIssue(b: Booking): boolean {
  return canRetrySync(b);
}
