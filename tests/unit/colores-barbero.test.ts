import { describe, expect, it } from "vitest";
import {
  COLORES_DE_BARBERO,
  coloresDeBarberos,
  estiloBarbero,
  type Booking,
} from "@/components/bookings/booking-look";

const barberos = Array.from({ length: COLORES_DE_BARBERO + 1 }, (_, i) => ({ id: `b${i}` }));
const colores = coloresDeBarberos(barberos);

const cita = (
  status: Booking["status"],
  barbero: string | null = "b1",
  kind: Booking["kind"] = "session"
) => ({ status, kind, barbero: barbero ? { id: barbero, name: "Toño" } : null });

describe("un color por barbero en Citas", () => {
  it("cada uno tiene el suyo y al acabarse se repiten", () => {
    expect(new Set(colores.values()).size).toBe(COLORES_DE_BARBERO);
    expect(colores.get(`b${COLORES_DE_BARBERO}`)).toBe(colores.get("b0"));
  });

  it("agregar a otro no cambia los que ya estaban", () => {
    expect(coloresDeBarberos(barberos.slice(0, 2)).get("b1")).toBe(colores.get("b1"));
  });

  it("agendada va toda de su color", () => {
    const e = estiloBarbero(cita("agendada"), colores);
    expect(e.box?.backgroundColor).toBe("var(--barbero-2)");
    expect(e.dot?.backgroundColor).toBe("var(--barbero-2)");
  });

  it("realizada, no asistió y bloqueo conservan su fondo y llevan la raya", () => {
    for (const c of [cita("realizada"), cita("no_show"), cita("agendada", "b1", "block")]) {
      const e = estiloBarbero(c, colores);
      expect(e.box).toEqual({ borderLeft: "4px solid var(--barbero-2)" });
      expect(e.dot).toBeUndefined();
      expect(e.raya).toEqual({ borderLeftColor: "var(--barbero-2)" });
    }
  });

  it("cancelada, sin barbero o de uno desconocido se queda como estaba", () => {
    for (const c of [cita("cancelada"), cita("agendada", null), cita("agendada", "otro")]) {
      expect(estiloBarbero(c, colores)).toEqual({});
    }
  });
});
