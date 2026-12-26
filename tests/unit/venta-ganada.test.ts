import { describe, expect, it } from "vitest";
import { ganaVenta } from "@/lib/venta-ganada";

const etapas = [
  { id: "nuevo", kind: "open" as const },
  { id: "ganado", kind: "won" as const },
  { id: "pagado", kind: "won" as const },
  { id: "perdido", kind: "lost" as const },
];

describe("ganaVenta", () => {
  it("festeja al entrar a una etapa ganada, aunque venga de perdida", () => {
    expect(ganaVenta(etapas, "nuevo", "ganado")).toBe(true);
    expect(ganaVenta(etapas, "perdido", "ganado")).toBe(true);
    expect(ganaVenta(etapas, null, "ganado")).toBe(true);
  });
  it("no festeja lo demás ni repite entre dos etapas ganadas", () => {
    expect(ganaVenta(etapas, "ganado", "pagado")).toBe(false);
    expect(ganaVenta(etapas, "ganado", "nuevo")).toBe(false);
    expect(ganaVenta(etapas, "nuevo", "perdido")).toBe(false);
    expect(ganaVenta(etapas, "nuevo", "borrada")).toBe(false);
  });
});
