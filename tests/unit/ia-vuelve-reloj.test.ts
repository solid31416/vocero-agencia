import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Barbería (2026-12-03) — «que se reactive a los 5 minutos después del último
 * mensaje de la persona del CRM»: un reloj, sin esperar a que el cliente escriba.
 */

const leer = (r: string) => readFileSync(path.resolve(__dirname, "../..", r), "utf8");

describe("reloj de la IA que vuelve sola", () => {
  const reloj = leer("src/server/inbox/ia-vuelve-reloj.ts");

  it("usa la misma regla de siempre y avisa a las pantallas", () => {
    expect(reloj).toMatch(/devolverALaIaSiToca\(conv\.organizationId, conv\.id, now\)/);
    expect(reloj).toMatch(/type: "conversation\.updated"/);
  });

  it("no manda nada al cliente y nunca toca pruebas", () => {
    expect(reloj).not.toMatch(/sendText|sendTemplate|despacharAlCerebro/);
    expect(reloj).toMatch(/eq\(c\.isTest, false\)/);
  });

  it("solo revisa las que podrían volver", () => {
    expect(reloj).toMatch(/inArray\(c\.handoffReason, \[\.\.\.MOTIVOS_QUE_VUELVEN\]\)/);
    expect(reloj).toMatch(/lte\(c\.aiPausedUntil, now\)/);
  });

  it("arranca con el servidor", () => {
    expect(leer("src/instrumentation.ts")).toMatch(/iniciarRelojIaVuelve\(\)/);
  });

  it("el contexto del bot dice cuándo escribió el equipo", () => {
    expect(leer("src/app/api/bot/context/route.ts")).toMatch(
      /lastTeamOutAt: conversation\.lastTeamOutAt\?\.toISOString\(\) \?\? null/
    );
  });
});
