import { describe, expect, it } from "vitest";
import { PLANTILLAS_SUGERIDAS } from "@/lib/plantillas-sugeridas";
import { countVariables, validateBodyVariables } from "@/lib/templates";

describe("Treviño AI · plantillas sugeridas", () => {
  it("son las 8, con nombres únicos que Meta acepta", () => {
    expect(PLANTILLAS_SUGERIDAS).toHaveLength(8);
    const nombres = PLANTILLAS_SUGERIDAS.map((p) => p.name);
    expect(new Set(nombres).size).toBe(8);
    for (const n of nombres) expect(n).toMatch(/^[a-z0-9_]{1,512}$/);
  });

  it.each(PLANTILLAS_SUGERIDAS.map((p) => [p.name, p] as const))(
    "%s: variables válidas y un ejemplo por variable",
    (_nombre, p) => {
      expect(validateBodyVariables(p.body)).toBeNull();
      expect(p.examples).toHaveLength(countVariables(p.body));
      expect(p.examples.every((e) => e.trim().length > 0)).toBe(true);
    }
  );
});
