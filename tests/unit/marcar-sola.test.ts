import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ajustesPorMarcarSchema, MARCAR_SOLA_POR_DEFECTO, NOTA_MARCADA_SOLA } from "@/lib/por-marcar";
import { todayInTz, zonedWallClockToUtc } from "@/lib/time/slots";

/**
 * Barbería (2026-12-03) — «Marcar Asistió sola»: al terminar el día de la
 * barbería, lo que nadie marcó queda como «Asistió», con nota.
 */

const leer = (r: string) => readFileSync(path.resolve(__dirname, "../..", r), "utf8");

describe("marcar «Asistió» sola", () => {
  const worker = leer("src/server/por-marcar/marcar-sola.ts");

  it("viene encendido y deja nota de que se marcó sola", () => {
    expect(MARCAR_SOLA_POR_DEFECTO).toBe(true);
    expect(NOTA_MARCADA_SOLA).toMatch(/Asistió/);
    expect(worker).toMatch(/NOTA_MARCADA_SOLA/);
  });

  it("solo citas agendadas, nunca de prueba ni bloqueos, de días que ya terminaron", () => {
    expect(worker).toMatch(/eq\(b\.kind, "session"\)/);
    expect(worker).toMatch(/eq\(b\.status, "agendada"\)/);
    expect(worker).toMatch(/eq\(b\.isTest, false\)/);
    expect(worker).toMatch(/lt\(b\.scheduledAt, inicioDeHoy\(ahora, zona\)\)/);
    expect(worker).toMatch(/status: "realizada"/);
  });

  it("respeta el interruptor de cada barbería y avisa a las pantallas", () => {
    expect(worker).toMatch(/leerMarcarSola\(a\.organizationId\)/);
    expect(worker).toMatch(/type: "booking\.updated"/);
    expect(worker).not.toMatch(/sendText|sendTemplate/);
  });

  it("arranca con el servidor", () => {
    expect(leer("src/instrumentation.ts")).toMatch(/iniciarMarcarSola\(\)/);
  });

  it("el día termina a medianoche de la barbería, no de UTC", () => {
    // 3 dic 2026, 05:30 UTC = 2 dic 23:30 en CDMX: el día 2 aún no termina.
    const ahora = new Date("2026-12-03T05:30:00Z");
    const zona = "America/Mexico_City";
    expect(todayInTz(ahora, zona)).toBe("2026-12-02");
    expect(zonedWallClockToUtc(todayInTz(ahora, zona), "00:00", zona)?.toISOString()).toBe("2026-12-02T06:00:00.000Z");
  });

  it("el ajuste acepta la espera, el interruptor o ambos, pero no nada", () => {
    expect(ajustesPorMarcarSchema.safeParse({ marcarSola: false }).success).toBe(true);
    expect(ajustesPorMarcarSchema.safeParse({ esperaMin: 20 }).success).toBe(true);
    expect(ajustesPorMarcarSchema.safeParse({}).success).toBe(false);
  });

  it("el interruptor está en «Por marcar»", () => {
    expect(leer("src/components/bookings/por-marcar.tsx")).toMatch(/Marcar «Asistió» sola al terminar el día/);
  });
});
