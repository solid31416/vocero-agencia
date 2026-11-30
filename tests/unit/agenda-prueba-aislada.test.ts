import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { citasEnContexto, citasParaContexto, type FilaCita } from "@/server/agenda/context";
import { rescheduleForConversation } from "@/server/agenda/service";

/**
 * Barbería — las citas reales y las del Laboratorio no se mezclan, en ningún
 * sentido. Se comprueba la consulta de verdad (el SQL que saldría), porque lo
 * que protege a un cliente real es su WHERE.
 */

const SLOT = "2026-12-01T16:00:00.000Z";
const AHORA = new Date("2026-11-30T18:31:00.000Z");

const { getDb } = vi.hoisted(() => ({ getDb: vi.fn() }));

vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb,
}));
vi.mock("@/server/agenda/offers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/agenda/offers")>()),
  getOffers: async () => [{ startUtc: SLOT, label: "mar 1 dic, 10:00" }],
}));
vi.mock("@/server/agenda/settings", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/agenda/settings")>();
  return { ...original, getSettings: async () => original.DEFAULT_CALENDAR_SETTINGS };
});
vi.mock("@/server/agenda/barberos", () => ({ listBarberos: async () => [] }));

/** Una base que contesta en orden y guarda cada WHERE, ya como SQL. */
function baseCon(...respuestas: unknown[][]) {
  const wheres: { sql: string; params: unknown[] }[] = [];
  getDb.mockReturnValue({
    select: () => {
      const filas = respuestas.shift() ?? [];
      const c: Record<string, unknown> = {};
      for (const m of ["from", "orderBy", "limit"]) c[m] = () => c;
      c.where = (w: SQL) => {
        const q = new PgDialect().sqlToQuery(w);
        wheres.push({ sql: q.sql, params: q.params });
        return c;
      };
      c.then = (ok: (v: unknown) => void) => Promise.resolve(filas).then(ok);
      return c;
    },
  });
  return wheres;
}

/** El valor con el que la consulta compara esa columna de `booking`. */
function valorDe(where: { sql: string; params: unknown[] }, columna: string): unknown {
  const m = where.sql.match(new RegExp(`"booking"\\."${columna}" = \\$(\\d+)`));
  return m ? where.params[Number(m[1]) - 1] : undefined;
}

beforeEach(() => {
  getDb.mockReset();
  vi.stubEnv("AGENDA", "on");
});
afterEach(() => vi.unstubAllEnvs());

describe("el contexto que lee el agente", () => {
  it("conversación real: solo citas reales del cliente, de cualquier conversación", async () => {
    const wheres = baseCon([]);
    await citasParaContexto("org_1", "ct_1", AHORA);
    expect(valorDe(wheres[0]!, "is_test")).toBe(false);
    expect(valorDe(wheres[0]!, "conversation_id")).toBeUndefined();
  });

  it("conversación de prueba: solo las citas de prueba de ESA conversación", async () => {
    const wheres = baseCon([]);
    await citasParaContexto("org_1", "ct_1", AHORA, "cv_lab");
    expect(valorDe(wheres[0]!, "is_test")).toBe(true);
    expect(valorDe(wheres[0]!, "conversation_id")).toBe("cv_lab");
    expect(valorDe(wheres[0]!, "organization_id")).toBe("org_1");
  });

  it("aunque la consulta trajera las dos, nunca se mezclan", () => {
    const fila = (id: string, isTest: boolean): FilaCita => ({
      id,
      kind: "session",
      status: "agendada",
      isTest,
      scheduledAt: new Date(SLOT),
      durationMinutes: 30,
      meetingLink: null,
      linkPending: false,
      updatedAt: AHORA,
    });
    const filas = [fila("bk_prueba", true), fila("bk_real", false)];
    expect(citasEnContexto(filas, "America/Monterrey", AHORA).next?.id).toBe("bk_real");
    expect(citasEnContexto(filas, "America/Monterrey", AHORA, true).next?.id).toBe("bk_prueba");
  });
});

describe("mover la cita desde una conversación", () => {
  // Sin cita que mover: lo que importa es dónde la buscó.
  async function dondeBusca(isTest: boolean) {
    const wheres = baseCon([{ contactId: "ct_1", isTest }], []);
    await expect(
      rescheduleForConversation({
        organizationId: "org_1",
        conversationId: "cv_1",
        startUtc: SLOT,
        now: AHORA,
      })
    ).rejects.toMatchObject({ code: "not_found" });
    return wheres[1]!;
  }

  it("real: nunca mueve una de prueba, y sí una agendada por el equipo", async () => {
    const where = await dondeBusca(false);
    expect(valorDe(where, "is_test")).toBe(false);
    expect(valorDe(where, "conversation_id")).toBeUndefined();
    expect(valorDe(where, "contact_id")).toBe("ct_1");
  });

  it("de prueba: nunca mueve una real ni la de otra corrida", async () => {
    const where = await dondeBusca(true);
    expect(valorDe(where, "is_test")).toBe(true);
    expect(valorDe(where, "conversation_id")).toBe("cv_1");
  });
});
