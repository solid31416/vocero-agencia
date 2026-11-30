import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería — desde cuándo está ofrecida cada hora.
 *
 * El agente vuelve a consultar antes de apartar. Si eso hiciera «nueva» una
 * hora que el cliente ya vio, su segunda cita (la de su hijo) nunca se podría
 * apartar: cada intento la volvería a ofrecer.
 */

const h = vi.hoisted(() => ({
  previas: [] as { startUtc: Date; offeredAt: Date }[],
  guardadas: [] as { startUtc: Date; offeredAt: Date }[],
}));

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDb: () => ({
    transaction: async (fn: (tx: unknown) => Promise<void>) =>
      fn({
        delete: () => ({ where: () => ({ returning: async () => h.previas }) }),
        insert: () => ({
          values: async (v: typeof h.guardadas) => {
            h.guardadas.push(...v);
          },
        }),
      }),
  }),
}));

import { replaceOffers } from "@/server/agenda/offers";

const AHORA = new Date("2026-12-01T14:00:00.000Z");
const ANTES = new Date("2026-12-01T13:58:00.000Z");
const A_LAS_10 = "2026-12-01T16:00:00.000Z";
const A_LAS_11 = "2026-12-01T17:00:00.000Z";
const oferta = (startUtc: string) => ({ startUtc, label: "x", barberoId: "brb_1" });

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
  h.previas = [];
  h.guardadas.length = 0;
});
afterEach(() => vi.useRealTimers());

describe("volver a consultar", () => {
  it("la hora que ya estaba ofrecida conserva desde cuándo; la nueva es de ahora", async () => {
    h.previas = [{ startUtc: new Date(A_LAS_10), offeredAt: ANTES }];
    await replaceOffers("org_1", "cv_1", [oferta(A_LAS_10), oferta(A_LAS_11)]);
    expect(h.guardadas.map((g) => g.offeredAt)).toEqual([ANTES, AHORA]);
  });

  it("después de apartar (la oferta se borró) todas son de ahora", async () => {
    await replaceOffers("org_1", "cv_1", [oferta(A_LAS_10)]);
    expect(h.guardadas[0]!.offeredAt).toEqual(AHORA);
  });
});
