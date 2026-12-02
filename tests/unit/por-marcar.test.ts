import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { appNavGroups } from "@/lib/nav";
import { ESPERA_POR_MARCAR_MIN, tocaMarcar, URL_POR_MARCAR } from "@/lib/por-marcar";

/**
 * Barbería — Citas → «Por marcar»: una cita llega ahí pasada su hora más la
 * espera, para marcar con un clic si el cliente asistió.
 */

const MIN = 60_000;
const cita = Date.parse("2026-12-02T23:00:00Z"); // 5:00 pm en Monterrey

describe("tocaMarcar", () => {
  it("la espera es de 15 minutos después de la hora", () => {
    expect(ESPERA_POR_MARCAR_MIN).toBe(15);
    expect(tocaMarcar(cita, cita)).toBe(false);
    expect(tocaMarcar(cita, cita + 14 * MIN)).toBe(false);
    expect(tocaMarcar(cita, cita + 15 * MIN)).toBe(true);
    expect(tocaMarcar(cita, cita + 3 * 60 * MIN)).toBe(true);
  });

  it("una cita por venir nunca", () => {
    expect(tocaMarcar(cita, cita - 60 * MIN)).toBe(false);
  });
});

describe("la pestaña", () => {
  it("existe y el menú cuenta en Citas", () => {
    const pagina = path.resolve(__dirname, "../../src/app/(app)/bookings/por-marcar/page.tsx");
    expect(URL_POR_MARCAR).toBe("/bookings/por-marcar");
    expect(existsSync(pagina)).toBe(true);
    expect(readFileSync(pagina, "utf8")).toMatch(/agendaEnabled\(\)\) notFound\(\)/);
    const citas = appNavGroups({ agenda: true, role: "admin" })
      .flatMap((g) => g.items)
      .find((i) => i.href === "/bookings");
    expect(citas?.porMarcar).toBe(true);
  });
});

describe("el tiempo de espera de cada barbería", () => {
  it("se puede elegir de 1 a 240 minutos", async () => {
    const { esperaSchema } = await import("@/lib/por-marcar");
    expect(esperaSchema.safeParse({ esperaMin: 5 }).success).toBe(true);
    for (const esperaMin of [0, 241, 2.5, "5"]) {
      expect(esperaSchema.safeParse({ esperaMin }).success).toBe(false);
    }
  });

  it("con 5 minutos, una cita de las 5:00 llega a las 5:05", () => {
    expect(tocaMarcar(cita, cita + 4 * MIN, 5)).toBe(false);
    expect(tocaMarcar(cita, cita + 5 * MIN, 5)).toBe(true);
  });
});
