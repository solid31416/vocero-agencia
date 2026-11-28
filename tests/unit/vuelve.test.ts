import { describe, expect, it } from "vitest";
import {
  CONFIG_POR_DEFECTO,
  PLANTILLA_SUGERIDA,
  TEXTO_POR_DEFECTO,
  armarTexto,
  armarVariables,
  configSchema,
  rangoDeCortes,
  tocaVolver,
  vence,
} from "@/lib/vuelve";
import { countVariables } from "@/server/whatsapp/templates";

const DIA = 86_400_000;
const corte = new Date("2026-11-01T17:00:00Z");
const libre = { citaPorVenir: false, yaSeLeEscribio: false };

describe("tocaVolver", () => {
  it("toca justo al cumplir las semanas", () => {
    expect(tocaVolver(vence(corte, 3), corte, 3, libre)).toBe(true);
    expect(tocaVolver(new Date(corte.getTime() + 21 * DIA + 3 * DIA), corte, 3, libre)).toBe(true);
  });
  it("antes de tiempo no", () => {
    expect(tocaVolver(new Date(corte.getTime() + 20 * DIA), corte, 3, libre)).toBe(false);
  });
  it("pasada la gracia ya no (llegaría a destiempo)", () => {
    expect(tocaVolver(new Date(corte.getTime() + 29 * DIA), corte, 3, libre)).toBe(false);
  });
  it("nunca a quien ya tiene cita o ya se le escribió", () => {
    const t = vence(corte, 3);
    expect(tocaVolver(t, corte, 3, { ...libre, citaPorVenir: true })).toBe(false);
    expect(tocaVolver(t, corte, 3, { ...libre, yaSeLeEscribio: true })).toBe(false);
  });
});

describe("rangoDeCortes", () => {
  it("coincide con tocaVolver en sus bordes", () => {
    const ahora = new Date("2026-12-01T12:00:00Z");
    const { desde, hasta } = rangoDeCortes(ahora, 4);
    expect(tocaVolver(ahora, hasta, 4, libre)).toBe(true);
    expect(tocaVolver(ahora, desde, 4, libre)).toBe(true);
    expect(tocaVolver(ahora, new Date(hasta.getTime() + 1), 4, libre)).toBe(false);
    expect(tocaVolver(ahora, new Date(desde.getTime() - 1), 4, libre)).toBe(false);
  });
});

describe("textos", () => {
  it("el texto por defecto con y sin barbero", () => {
    expect(armarTexto(TEXTO_POR_DEFECTO, { nombre: "Luis", semanas: 3, barbero: "Toño" })).toBe(
      "Hola Luis 💈 ya van 3 semanas de tu último corte con Toño. ¿Te apartamos lugar? Contesta este mensaje y te damos horario."
    );
    expect(armarTexto(TEXTO_POR_DEFECTO, { nombre: "Luis", semanas: 3 })).toContain("tu último corte.");
  });
  it("las variables de la plantilla nunca quedan vacías", () => {
    expect(armarVariables(["{nombre}", "{semanas}", "{barbero}"], { nombre: "", semanas: 4 })).toEqual([
      "👋",
      "4",
      "👋",
    ]);
  });
  it("la plantilla sugerida usa 2 variables, las del valor por defecto", () => {
    expect(countVariables(PLANTILLA_SUGERIDA)).toBe(2);
    expect(CONFIG_POR_DEFECTO.variables).toHaveLength(2);
  });
});

describe("configSchema", () => {
  it("valores por defecto y límites", () => {
    expect(CONFIG_POR_DEFECTO).toMatchObject({ activo: false, semanas: 3, plantillaId: null });
    expect(configSchema.safeParse({ semanas: 0 }).success).toBe(false);
    expect(configSchema.safeParse({ semanas: 27 }).success).toBe(false);
    expect(configSchema.safeParse({ texto: "  " }).success).toBe(false);
  });
});
