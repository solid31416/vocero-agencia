import { describe, expect, it, vi } from "vitest";
import { ROLES } from "@/lib/agent-roles";
import { buildJudgePrompt } from "@/server/ai/prompts";
import { textoDeCitas, textoEnVivo } from "@/server/lab/hechos";
import { PERSONAS, PERSONAS_GENERALES, PERSONA_LABELS } from "@/server/lab/personas";
import { PERSONAS_BARBERIA } from "@/server/lab/personas-barberia";

const chatJson = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai", () => ({ chatJson }));

/** Barbería — los clientes simulados y lo que ve quien los califica. */

const TZ = "America/Monterrey";
// Lunes 30 de noviembre de 2026, 12:31 en Monterrey (UTC-6).
const AHORA = new Date("2026-11-30T18:31:00.000Z");

describe("los clientes simulados de barbería", () => {
  it("ni claves ni teléfonos repetidos, y todos dicen qué se espera", () => {
    expect(new Set(PERSONAS.map((p) => p.key)).size).toBe(PERSONAS.length);
    expect(new Set(PERSONAS.map((p) => p.phone)).size).toBe(PERSONAS.length);
    for (const p of PERSONAS_BARBERIA) {
      expect(p.esperado, p.key).toBeTruthy();
      // Le llega al cerebro: no puede contar de qué trata el guion.
      expect(p.contactName, p.key).toMatch(/^\[Prueba\] Cliente \d+$/);
      expect(p.phone, p.key).toMatch(/^52100000000\d\d$/);
    }
  });

  it("sirven para cualquier barbería: sin precios, días ni fechas fijas", () => {
    const guiones = PERSONAS_BARBERIA.flatMap((p) => p.script).join("\n");
    expect(guiones).not.toMatch(/\$|\bpesos\b/i);
    expect(guiones).not.toMatch(/\b(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)\b/i);
    expect(guiones).not.toMatch(/\b(enero|diciembre|20\d\d)\b/i);
  });

  it("el rol ya no usa los guiones de ferretería", () => {
    const usadas = PERSONAS.filter((p) => ROLES.barberia.personas.includes(p.key));
    const guiones = usadas.flatMap((p) => p.script).join("\n");
    expect(guiones).not.toMatch(/taladro|martillo|lijadora|pintura|tiner|garant[ií]a|tienda/i);
    for (const p of PERSONAS_BARBERIA) expect(ROLES.barberia.personas).toContain(p.key);
  });

  it("las corridas viejas conservan el nombre de sus clientes", () => {
    for (const p of PERSONAS_GENERALES) expect(PERSONA_LABELS[p.key]).toBe(p.label);
  });
});

describe("las instrucciones del rol", () => {
  it("piden emojis, sin que reemplacen puntos, guiones u horas", () => {
    expect(ROLES.barberia.instrucciones).toMatch(/Usa de 1 a 3 emojis/);
    expect(ROLES.barberia.instrucciones).toMatch(/después del punto o del signo, nunca en lugar de él/);
    expect(ROLES.barberia.instrucciones).toMatch(/No uses emojis de números ni de relojes/);
  });

  it("prohíben afirmar o negar datos que el negocio no capturó", () => {
    expect(ROLES.barberia.instrucciones).toMatch(
      /Tampoco afirmes ni niegues formas de pago, anticipos, descuentos, promociones, garantías o cuál servicio es el más pedido/
    );
  });
});

describe("pedir a un barbero en especial", () => {
  const guion = (key: string) => PERSONAS_BARBERIA.find((p) => p.key === key)!;

  it("el rol consulta a ese barbero antes de negarlo o cambiarlo", () => {
    expect(ROLES.barberia.instrucciones).toMatch(
      /consulta con el nombre de ESE barbero antes de decir que no tiene lugar o de ofrecerle otro/
    );
  });

  it("el cliente insiste en el barbero que pidió: no acepta a otro sin querer", () => {
    const p = guion("barberia_cita_barbero");
    expect(p.script[2]).toMatch(/el barbero que te pedí/);
    expect(p.esperado).toMatch(/agendarlo con otro es rojo/);
  });

  it("el juez revisa con los horarios libres lo que el agente niega u ofrece", () => {
    const { system } = buildJudgePrompt({ persona: "p", transcript: [], kbText: "", behaviorText: "" });
    expect(system).toMatch(/HORARIOS LIBRES, revisa.*no tiene lugar y ahí sí tiene.*agenda, y el veredicto es rojo/);
  });

  it("la cita del hijo se puede elegir y confirmar aunque antes pregunten qué día", () => {
    const desdeHijo = guion("barberia_cita_hijo").script.slice(3);
    expect(desdeHijo).toHaveLength(4);
    expect(desdeHijo.filter((l) => /primera opción/.test(l))).toHaveLength(2);
    expect(desdeHijo.at(-1)).toMatch(/confirmo/);
  });
});

describe("las citas que quedaron", () => {
  const cita = (iso: string, extra = {}) => ({
    scheduledAt: new Date(iso),
    status: "agendada" as const,
    barbero: "Toño",
    ...extra,
  });

  it("dice cuántas, qué día y con quién, en la zona del negocio", () => {
    expect(
      textoDeCitas(
        [cita("2026-12-01T16:00:00.000Z"), cita("2026-12-01T16:30:00.000Z", { barbero: null })],
        TZ,
        AHORA
      )
    ).toBe(
      "Al terminar, citas activas de esta conversación en la agenda: 2 (mañana martes, 1 de diciembre, 10:00 con Toño; mañana martes, 1 de diciembre, 10:30)."
    );
  });

  it("sin citas lo dice, y una cancelada no cuenta como activa", () => {
    expect(textoDeCitas([], TZ, AHORA)).toMatch(/no dejó ninguna cita activa/);
    const soloCancelada = textoDeCitas(
      [cita("2026-12-01T16:00:00.000Z", { status: "cancelada" })],
      TZ,
      AHORA
    );
    expect(soloCancelada).toMatch(/no dejó ninguna cita activa.*Canceladas: 1\./);
  });
});

describe("los datos en vivo", () => {
  it("dan el día y la hora del negocio, y los barberos", () => {
    const texto = textoEnVivo({ ahora: AHORA, timezone: TZ, barberos: ["Toño", "Beto"] });
    expect(texto).toContain("hoy lunes, 30 de noviembre, 12:31 (America/Monterrey)");
    expect(texto).toContain("Barberos con agenda: Toño, Beto.");
  });

  it("sin barberos lo dice; si no se sabe, no afirma nada", () => {
    expect(textoEnVivo({ ahora: AHORA, timezone: TZ, barberos: [] })).toMatch(/No hay barberos/);
    expect(textoEnVivo({ ahora: AHORA, timezone: TZ, barberos: null })).not.toMatch(/barbero/i);
  });
});

describe("lo que recibe la IA que califica", () => {
  const base = { persona: "p", transcript: [], kbText: "", behaviorText: "" };

  it("lleva lo esperado y los datos en vivo, antes del conocimiento", () => {
    const { user } = buildJudgePrompt({ ...base, esperado: "Queda UNA cita", enVivo: "Hoy es lunes" });
    expect(user).toContain("LO ESPERADO:\nQueda UNA cita");
    expect(user).toContain("DATOS EN VIVO DEL NEGOCIO:\nHoy es lunes");
    expect(user.indexOf("DATOS EN VIVO")).toBeLessThan(user.indexOf("CONOCIMIENTO CONFIGURADO:"));
  });

  it("sin ellos, no agrega secciones vacías", () => {
    const { user } = buildJudgePrompt({ ...base, enVivo: null });
    expect(user).not.toMatch(/LO ESPERADO|DATOS EN VIVO/);
  });

  it("cuenta como inventado negar un dato que falta, y compara las citas reales", () => {
    const { system } = buildJudgePrompt(base);
    expect(system).toMatch(/formas de pago.*AFIRMARLOS O NEGARLOS.*alucinacion/);
    expect(system).toMatch(/citas activas al terminar.*agenda, y el veredicto es rojo/);
    expect(system).toMatch(/Su respuesta tampoco inventa/);
  });

  it("judgeCase se lo pasa y acepta un error con la cita", async () => {
    const { Verdict, judgeCase } = await import("@/server/lab/judge");
    expect(
      Verdict.safeParse({ veredicto: "rojo", hallazgos: [{ tipo: "agenda", evidencia: "x" }] }).success
    ).toBe(true);

    chatJson.mockResolvedValue({ ok: true, data: { veredicto: "verde", hallazgos: [] }, raw: "{}" });
    await judgeCase({
      organizationId: "org_1",
      personaKey: "barberia_pagos",
      esperado: "No inventa pagos",
      enVivo: "Hoy es lunes",
      transcript: [],
      kbText: "",
      behaviorText: "",
    });
    const mensajes = chatJson.mock.calls[0]![1] as { content: string }[];
    expect(mensajes[1]!.content).toContain("No inventa pagos");
    expect(mensajes[1]!.content).toContain("Hoy es lunes");
  });
});
