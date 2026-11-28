import { describe, expect, it } from "vitest";
import {
  direccionDelHistorial,
  estadoDelHistorial,
  identidadDelHilo,
} from "@/server/inbox/coexistencia";

/**
 * TrevinoAI — Coexistencia: las reglas puras con que entra el historial de
 * la app del teléfono. La escritura en BD sigue el camino de los ecos (008).
 */
describe("historial de coexistencia", () => {
  it("la identidad del hilo es el teléfono del cliente; sin él, su BSUID", () => {
    expect(identidadDelHilo({ context: { wa_id: "5218262987846", user_id: "MX.123" } })).toMatchObject({
      phone: expect.any(String),
      waUserId: "MX.123",
    });
    expect(identidadDelHilo({ context: { user_id: "MX.123" } })).toEqual({
      identity: "bsuid:MX.123",
      phone: null,
      waUserId: "MX.123",
      profileName: null,
    });
    expect(identidadDelHilo({ context: {} })).toBeNull();
  });

  it("del cliente si `from` es su teléfono o su BSUID; si no, lo mandó el negocio desde la app", () => {
    const cliente = identidadDelHilo({ context: { wa_id: "5218112223344", user_id: "MX.9" } })!;
    const base = { id: "wamid.1", timestamp: "1764300000", type: "text" };
    expect(direccionDelHistorial({ ...base, from: "5218112223344" }, cliente)).toBe("in");
    expect(direccionDelHistorial({ ...base, from_user_id: "MX.9" }, cliente)).toBe("in");
    expect(direccionDelHistorial({ ...base, from: "5218262987846", to: "5218112223344" }, cliente)).toBe("out");
  });

  it("el estado de Meta se traduce a los del CRM", () => {
    expect(estadoDelHistorial("READ", "out")).toBe("read");
    expect(estadoDelHistorial("played", "in")).toBe("read");
    expect(estadoDelHistorial("ERROR", "out")).toBe("failed");
    expect(estadoDelHistorial(undefined, "in")).toBe("delivered");
    expect(estadoDelHistorial("algo-nuevo", "out")).toBe("sent");
  });
});
