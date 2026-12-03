import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { countVariables } from "@/lib/templates";
import { PLANTILLA_SUGERIDA as RECORDATORIO } from "@/lib/recordatorios";
import { PLANTILLA_SUGERIDA as RESENAS } from "@/lib/resenas";
import { PLANTILLA_SUGERIDA as VUELVE } from "@/lib/vuelve";

/**
 * Barbería (2026-12-03) — cada barbería conecta su número y empieza sin
 * plantillas: cada aviso trae un botón para mandar la sugerida a Meta.
 */

const leer = (r: string) => readFileSync(path.resolve(__dirname, "../..", r), "utf8");

describe("botón «Crear esta plantilla en Meta»", () => {
  const componente = leer("src/components/settings/plantilla-sugerida.tsx");

  it("usa el mismo camino que Ajustes → Plantillas y pregunta antes", () => {
    expect(componente).toMatch(/fetch\("\/api\/templates", \{\s*method: "POST"/);
    expect(componente).toMatch(/window\.confirm/);
    expect(componente).toMatch(/language: "es_MX"/);
  });

  it("está en los tres avisos, con su categoría y un ejemplo por variable", () => {
    const casos = [
      ["recordatorios-card.tsx", "recordatorio_cita", "UTILITY", RECORDATORIO],
      ["vuelve-card.tsx", "vuelve_por_tu_corte", "MARKETING", VUELVE],
      ["resenas-card.tsx", "calificanos", "MARKETING", RESENAS],
    ] as const;
    for (const [archivo, nombre, categoria, cuerpo] of casos) {
      const card = leer(`src/components/settings/${archivo}`);
      expect(card).toMatch(new RegExp(`nombre="${nombre}"`));
      expect(card).toMatch(new RegExp(`categoria="${categoria}"`));
      const ejemplos = /ejemplos=\{\[(.*?)\]\}/.exec(card)?.[1]?.split(",").length ?? 0;
      expect(ejemplos).toBe(countVariables(cuerpo));
    }
  });
});
