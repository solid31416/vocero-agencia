import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Barbería — pausar o reanudar la IA junto al nombre del contacto, en el chat
 * (traído de Domos y Treviño AI; lo pidió el dueño el 2026-12-03).
 */

const leer = (r: string) => readFileSync(path.resolve(__dirname, "../..", r), "utf8");

describe("IA a la mano en el chat", () => {
  it("el encabezado del chat dibuja el botón con el mismo PATCH que Detalles", () => {
    const bandeja = leer("src/components/inbox/inbox-client.tsx");
    expect(bandeja).toMatch(/import \{ IaRapida \} from "\.\/ia-rapida"/);
    expect(bandeja).toMatch(/<IaRapida conversation=\{selected\} onPatchConversation=\{patchConversation\} \/>/);
  });

  it("reanuda de un toque y al pausar pregunta por cuánto", () => {
    const boton = leer("src/components/inbox/ia-rapida.tsx");
    expect(boton).toMatch(/traspaso \? \{ reactivate: true \} : \{ aiEnabled: true \}/);
    expect(boton).toMatch(/\{ aiEnabled: false, pauseFor: o\.valor \}/);
    for (const t of ["5 minutos", "1 hora", "Hasta mañana", "Indefinida", "IA activa", "IA en pausa · Reanudar", "Humano · Reanudar IA"]) {
      expect(boton).toContain(t);
    }
  });
});
