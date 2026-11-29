import { describe, expect, it } from "vitest";
import { tocaReiniciar } from "@/lib/demo";

// Ciudad de México es UTC-6 (sin horario de verano desde 2022).
const mx = (iso: string) => new Date(`${iso}-06:00`);

describe("tocaReiniciar", () => {
  it("sin siembra previa, siempre", () => {
    expect(tocaReiniciar(null, mx("2026-11-28T15:00:00"))).toBe(true);
  });
  it("el mismo día de la barbería, no", () => {
    expect(tocaReiniciar(mx("2026-11-28T04:10:00"), mx("2026-11-28T23:50:00"))).toBe(false);
  });
  it("al día siguiente, antes de las 4:00 todavía no", () => {
    expect(tocaReiniciar(mx("2026-11-28T04:10:00"), mx("2026-11-29T03:59:00"))).toBe(false);
  });
  it("al día siguiente, desde las 4:00 sí", () => {
    expect(tocaReiniciar(mx("2026-11-28T04:10:00"), mx("2026-11-29T04:00:00"))).toBe(true);
  });
  it("si estuvo apagada varios días, al volver toca", () => {
    expect(tocaReiniciar(mx("2026-11-20T10:00:00"), mx("2026-11-28T12:00:00"))).toBe(true);
  });
});
