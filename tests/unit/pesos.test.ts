import { describe, expect, it } from "vitest";
import { pesos } from "@/lib/pesos";

describe("pesos", () => {
  it("sin centavos cuando no hay", () => {
    expect(pesos(25_000)).toBe("$250");
    expect(pesos(25_050)).toBe("$250.50");
  });
});
