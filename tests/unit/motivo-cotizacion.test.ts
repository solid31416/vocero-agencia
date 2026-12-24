import { describe, expect, it } from "vitest";
import { toHandoffReason } from "@/server/bot/handoff";

/** El modelo a veces dice el motivo con sus palabras en vez de con la clave. */
describe("motivo del traspaso por una cotización", () => {
  it.each(["El cliente aceptó la cotización", "Aceptó su cotización, falta el anticipo", "cotizacion_aceptada"])(
    "«%s» es cotización aceptada",
    (motivo) => expect(toHandoffReason(motivo)).toBe("cotizacion_aceptada")
  );
  it("una cotización por preparar no es una aceptada", () => {
    expect(toHandoffReason("Cotización lista para preparar: 12 personas")).toBe("cotizacion");
  });
  it("lo demás sigue igual", () => {
    expect(toHandoffReason("hostilidad")).toBe("hostilidad");
    expect(toHandoffReason("no supo qué contestar")).toBe("modelo");
  });
});
