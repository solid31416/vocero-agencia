import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería como producto base: una instalación nueva nace como recepción de
 * barbería (apagada), sin la marca Vocero, y el asistente dice qué falta para
 * que el agente agende solo. La base de datos es falsa: interesa la decisión.
 */

const filas = vi.hoisted(() => ({ organizaciones: [] as { id: string; metadata: string | null }[] }));
const insertados = vi.hoisted(() => [] as Record<string, unknown>[]);

vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const tx = {
    execute: () => Promise.resolve(),
    select: () => ({ from: () => Promise.resolve([{ n: 0 }]) }),
    insert: (tabla: unknown) => ({
      values: (v: Record<string, unknown>) => {
        if (tabla === real.schema.agentProfile) insertados.push(v);
        return Promise.resolve();
      },
    }),
  };
  const db = {
    transaction: (fn: (t: typeof tx) => Promise<void>) => fn(tx),
    select: () => ({
      from: () => ({
        limit: () => Promise.resolve(filas.organizaciones),
        where: () => ({ limit: () => Promise.resolve(filas.organizaciones) }),
      }),
    }),
  };
  return { ...real, getDb: () => db };
});

import { ROLES, camposDelRol } from "@/lib/agent-roles";
import { esNombreDeFabrica, NOMBRE_PROVISIONAL_BARBERIA } from "@/lib/branding";
import { onUserCreated } from "@/server/auth/on-signup";
import { conexionesDesde } from "@/server/barberia/conexiones";
import { getBranding } from "@/server/branding";
import type { OnboardingStatus, ReadinessStep } from "@/server/onboarding/status";

beforeEach(() => {
  filas.organizaciones = [];
  insertados.length = 0;
  vi.stubEnv("AGENDA", "on");
});
afterEach(() => vi.unstubAllEnvs());

describe("el alta de una barbería nueva", () => {
  it("nace con el rol de recepción cargado y sin encender", async () => {
    await onUserCreated("usr_1", "Pepe");
    expect(insertados).toHaveLength(1);
    expect(insertados[0]).toMatchObject(camposDelRol("barberia"));
    expect(insertados[0]!.instructions).toBe(ROLES.barberia.instrucciones);
    // `enabled` queda en su valor de fábrica (false): nadie contesta solo.
    expect(insertados[0]).not.toHaveProperty("enabled");
  });

  it("sin agenda, el perfil nace como siempre", async () => {
    vi.stubEnv("AGENDA", "");
    await onUserCreated("usr_1", "Pepe");
    expect(insertados[0]).not.toHaveProperty("role");
    expect(insertados[0]).not.toHaveProperty("instructions");
  });
});

describe("la marca antes de que el dueño ponga la suya", () => {
  it("sin organización (la pantalla de registro) no dice Vocero", async () => {
    expect((await getBranding()).name).toBe(NOMBRE_PROVISIONAL_BARBERIA);
  });

  it("con organización sin marca, tampoco", async () => {
    filas.organizaciones = [{ id: "org_1", metadata: null }];
    expect((await getBranding("org_1")).name).toBe(NOMBRE_PROVISIONAL_BARBERIA);
  });

  it("la marca guardada manda", async () => {
    filas.organizaciones = [
      { id: "org_1", metadata: JSON.stringify({ branding: { name: "PepeBarber", accent: "#3f5972" } }) },
    ];
    expect(await getBranding("org_1")).toMatchObject({ name: "PepeBarber", accent: "#3f5972" });
  });

  it("sin agenda sigue siendo Vocero", async () => {
    vi.stubEnv("AGENDA", "");
    expect((await getBranding()).name).toBe("Vocero");
  });

  it("el nombre provisional y el de Vocero cuentan como «falta»", () => {
    for (const n of ["", "  ", "Vocero", NOMBRE_PROVISIONAL_BARBERIA]) expect(esNombreDeFabrica(n)).toBe(true);
    expect(esNombreDeFabrica("PepeBarber")).toBe(false);
  });
});

describe("el paso «WhatsApp y agente»", () => {
  const CLAVES = ["profile", "ai", "whatsapp", "brain", "calendar"] as const;
  const estado = (
    cambios: Partial<Record<ReadinessStep["key"], Partial<ReadinessStep>>> = {},
    enabled = false
  ): OnboardingStatus => ({
    enabled,
    steps: CLAVES.map((key) => ({
      key,
      label: key,
      status: "ready",
      nextAction: "",
      href: null,
      problem: null,
      ...cambios[key],
    })),
  });
  const conRol = { instructions: "Eres la recepción", escalationRules: "Pasa a una persona" };
  const agente = (e: ReturnType<typeof conexionesDesde>) => e.pasos.find((p) => p.key === "agente")!;

  it("con todo listo y apagado ofrece encender; encendido, queda completo", () => {
    expect(conexionesDesde(estado(), conRol)).toMatchObject({
      puedeEncender: true,
      puedeProbar: true,
      completo: false,
      faltaRol: false,
    });
    expect(conexionesDesde(estado({}, true), conRol)).toMatchObject({ puedeEncender: false, completo: true });
  });

  it("sin nada escrito ofrece cargar el rol, aunque haya conocimiento (perfil «listo»)", () => {
    const e = conexionesDesde(estado(), { instructions: "  ", escalationRules: null });
    expect(e).toMatchObject({ faltaRol: true, puedeEncender: false, puedeProbar: false });
    expect(agente(e)).toMatchObject({ listo: false });
    expect(agente(e).aviso).toMatch(/cárgale su rol/);
  });

  it("con reglas propias pero sin instrucciones no ofrece cargar el rol: las pisaría", () => {
    const e = conexionesDesde(estado(), { instructions: null, escalationRules: "Mis reglas" });
    expect(e.faltaRol).toBe(false);
    expect(agente(e).aviso).toMatch(/instrucciones/);
  });

  it("con el servicio del agente caído no se puede encender ni probar", () => {
    const e = conexionesDesde(estado({ brain: { status: "pending" } }), conRol);
    expect(e).toMatchObject({ puedeEncender: false, puedeProbar: false });
    expect(agente(e).aviso).toMatch(/no responde/);
  });

  it("sin WhatsApp no se enciende, pero sí se puede probar en el Laboratorio", () => {
    const e = conexionesDesde(estado({ whatsapp: { status: "pending", problem: "Token vencido" } }), conRol);
    expect(e).toMatchObject({ puedeEncender: false, puedeProbar: true, completo: false });
    expect(e.pasos.find((p) => p.key === "whatsapp")).toMatchObject({ listo: false, aviso: "Token vencido" });
  });

  it("sin IA dice por qué falló la llave", () => {
    const e = conexionesDesde(estado({ ai: { status: "pending", problem: "Llave rechazada" } }), conRol);
    expect(e.puedeProbar).toBe(false);
    expect(e.pasos.find((p) => p.key === "ia")).toMatchObject({ listo: false, aviso: "Llave rechazada" });
  });

  it("encendido pero con algo pendiente no cuenta como completo", () => {
    expect(conexionesDesde(estado({ ai: { status: "pending" } }, true), conRol)).toMatchObject({
      encendido: true,
      completo: false,
      puedeEncender: false,
    });
  });
});
