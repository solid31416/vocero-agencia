import { describe, expect, it } from "vitest";
import {
  CONFIG_POR_DEFECTO,
  PLANTILLA_SUGERIDA,
  TEXTO_POR_DEFECTO,
  armarTexto,
  armarVariables,
  configSchema,
  rangoDeCortes,
  semanasDelCliente,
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

describe("semanasDelCliente (cada cliente con su tiempo)", () => {
  const dias = (...n: number[]) => n.map((d) => new Date(corte.getTime() + d * DIA));

  it("lo que dijo el cliente gana; con cabello y barba, lo que llegue antes", () => {
    expect(semanasDelCliente({ cabello_cada_semanas: 3 }, [], 4)).toEqual({ semanas: 3, fuente: "cliente" });
    expect(semanasDelCliente({ cabello_cada_semanas: 4, barba_cada_semanas: 2 }, [], 4)).toEqual({ semanas: 2, fuente: "cliente" });
    // El dueño lo corrigió a mano como texto.
    expect(semanasDelCliente({ barba_cada_semanas: " 5 " }, [], 4).semanas).toBe(5);
    // Gana aunque sus visitas digan otra cosa.
    expect(semanasDelCliente({ cabello_cada_semanas: 6 }, dias(0, 14, 28), 4).semanas).toBe(6);
  });

  it("un valor raro en la ficha no cuenta", () => {
    for (const v of [0, 27, -1, "pronto", null, true]) {
      expect(semanasDelCliente({ cabello_cada_semanas: v }, [], 4)).toEqual({ semanas: 4, fuente: "general" });
    }
  });

  it("sin dato, aprende de 3 visitas o más (la mediana)", () => {
    expect(semanasDelCliente(null, dias(0, 21, 42), 4)).toEqual({ semanas: 3, fuente: "visitas" });
    expect(semanasDelCliente({}, dias(0, 14, 28, 90), 4)).toEqual({ semanas: 2, fuente: "visitas" });
  });

  it("con menos de 3 visitas usa el general; el mismo día es una sola visita", () => {
    expect(semanasDelCliente(null, dias(0, 21), 4)).toEqual({ semanas: 4, fuente: "general" });
    expect(semanasDelCliente(null, [corte, new Date(corte.getTime() + 3_600_000), ...dias(21)], 4).fuente).toBe("general");
  });

  it("lo aprendido se queda entre 1 y 26 semanas", () => {
    expect(semanasDelCliente(null, dias(0, 2, 4), 4).semanas).toBe(1);
    expect(semanasDelCliente(null, dias(0, 300, 600), 4).semanas).toBe(26);
  });
});
