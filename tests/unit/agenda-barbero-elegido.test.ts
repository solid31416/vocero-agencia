import { getTableName, type Table } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería — agendar es ver el calendario del barbero que pidió el cliente:
 * si está libre a esa hora, se aparta con él; si no, no se guarda nada y salen
 * SUS horarios. Las rutas, la cita y la disponibilidad son las de verdad; lo
 * falso es lo que se lee y se escribe en la base.
 */

// Martes 1 de diciembre de 2026 en Ciudad de México (UTC-6).
const AHORA = new Date("2026-12-01T14:00:00.000Z"); // 08:00
const A_LAS_10 = "2026-12-01T16:00:00.000Z";
const A_LAS_11 = "2026-12-01T17:00:00.000Z";

const h = vi.hoisted(() => ({
  ocupado: [] as unknown[],
  insertadas: [] as Record<string, unknown>[],
  movidas: [] as Record<string, unknown>[],
  ofertas: [] as { startUtc: string; label: string; barberoId?: string | null }[],
  reemplazos: [] as { startUtc: string; barberoId?: string | null }[][],
}));

vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const cita = (v: object) => ({
    id: "bk_1",
    organizationId: "org_1",
    kind: "session",
    status: "agendada",
    contactId: "ct_1",
    scheduledAt: new Date("2026-12-03T16:00:00.000Z"),
    durationMinutes: 60,
    barberoId: "brb_pichi",
    meetingLink: null,
    linkPending: false,
    externalRef: null,
    isTest: false,
    ...v,
  });
  const select = () => {
    let tabla = "";
    const c: Record<string, unknown> = {};
    c.from = (t: Table) => {
      tabla = getTableName(t);
      return c;
    };
    for (const m of ["where", "orderBy", "leftJoin"]) c[m] = () => c;
    const filas = (conLimite: boolean): unknown[] => {
      if (tabla === "conversation") return [{ id: "cv_1", contactId: "ct_1", isTest: false }];
      if (tabla === "contact") return [{ name: "Elena" }];
      // Con límite es la cita que se va a mover; sin él, lo que ocupa agenda.
      if (tabla === "booking") return conLimite ? [cita({})] : h.ocupado;
      return [];
    };
    c.limit = () => Promise.resolve(filas(true));
    c.then = (ok: (v: unknown) => void) => Promise.resolve(filas(false)).then(ok);
    return c;
  };
  return {
    ...real,
    getDb: () => ({
      select,
      insert: () => ({
        values: (v: Record<string, unknown>) => ({
          returning: async () => {
            h.insertadas.push(v);
            return [cita(v)];
          },
        }),
      }),
      update: () => ({
        set: (v: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => {
              if (v.scheduledAt) h.movidas.push(v);
              return [cita({ ...h.insertadas[0], ...v })];
            },
          }),
        }),
      }),
    }),
  };
});
vi.mock("@/server/agenda/settings", async (original) => ({
  ...(await original<typeof import("@/server/agenda/settings")>()),
  getSettings: async () => ({
    weeklyHours: { tue: [{ start: "10:00", end: "13:00" }] },
    slotMinutes: 60,
    bufferMinutes: 0,
    minNoticeHours: 0,
    maxDaysAhead: 7,
    timezone: "America/Mexico_City",
    connector: "enlace-fijo",
    meetingLink: null,
  }),
}));
vi.mock("@/server/agenda/barberos", () => ({
  listBarberos: async () =>
    [
      ["brb_tono", "Toño barber"],
      ["brb_pichi", "pichibarber"],
      ["brb_tiko", "tikobarber"],
    ].map(([id, name], position) => ({
      id,
      name,
      description: null,
      weeklyHours: null,
      active: true,
      position,
    })),
}));
vi.mock("@/server/agenda/offers", async (original) => ({
  ...(await original<typeof import("@/server/agenda/offers")>()),
  getOffers: async () => h.ofertas,
  clearOffers: async () => {},
  replaceOffers: async (_org: string, _conv: string, slots: (typeof h.reemplazos)[number]) => {
    h.reemplazos.push(slots);
  },
}));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: async () => ({
    createMeeting: async () => ({ externalId: null, joinUrl: null }),
  }),
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_1",
}));
vi.mock("@/server/events/bus", () => ({ publish: () => {} }));

import { GET } from "@/app/api/bot/availability/route";
import { PATCH, POST } from "@/app/api/bot/bookings/route";

const ocupa = (barberoId: string, inicio: string) => ({
  id: `bk_${barberoId}`,
  scheduledAt: new Date(inicio),
  durationMinutes: 60,
  barberoId,
});

type Hueco = {
  startUtc: string;
  label: string;
  agenda: { id: string; name: string };
  otrasAgendas?: { id: string; name: string }[];
};

async function consulta(extra = ""): Promise<Hueco[]> {
  const res = await GET(
    new Request(`http://localhost/api/bot/availability?conversationId=cv_1&date=2026-12-01${extra}`)
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { slots: Hueco[] }).slots;
}

async function reserva(metodo: "POST" | "PATCH", cuerpo: object) {
  const req = new Request("http://localhost/api/bot/bookings", {
    method: metodo,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ conversationId: "cv_1", ...cuerpo }),
  });
  const res = await (metodo === "POST" ? POST(req) : PATCH(req));
  return {
    status: res.status,
    body: (await res.json()) as {
      label?: string;
      error?: { code: string };
      slots?: { startUtc: string; label: string }[];
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
  vi.stubEnv("AGENDA", "on");
  h.ocupado = [ocupa("brb_tono", A_LAS_11)];
  h.insertadas.length = 0;
  h.movidas.length = 0;
  h.reemplazos.length = 0;
  // Lo que se ofreció en la consulta de todos: las 10 y las 11, con pichibarber.
  h.ofertas = [A_LAS_10, A_LAS_11].map((startUtc) => ({
    startUtc,
    label: "con pichibarber",
    barberoId: "brb_pichi",
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("consultar", () => {
  it("sin barbero: cada hora una vez, y dice TODOS los que están libres", async () => {
    const [diez, once] = await consulta();
    expect(diez!.agenda.name).toBe("pichibarber");
    expect(diez!.otrasAgendas).toEqual([
      { id: "brb_tono", name: "Toño barber" },
      { id: "brb_tiko", name: "tikobarber" },
    ]);
    // A las 11 Toño tiene cita: no sale.
    expect(once!.otrasAgendas).toEqual([{ id: "brb_tiko", name: "tikobarber" }]);
    // La etiqueta sigue con uno solo: se le repite al cliente al confirmar.
    expect(diez!.label).toMatch(/con pichibarber$/);
  });

  it("con barbero: solo los suyos, sin los demás", async () => {
    const suyos = await consulta("&agendaId=brb_tono");
    expect(suyos.map((s) => s.startUtc)).toEqual([A_LAS_10, "2026-12-01T18:00:00.000Z"]);
    expect(suyos.every((s) => s.agenda.id === "brb_tono" && !s.otrasAgendas)).toBe(true);
    expect(h.reemplazos.at(-1)!.every((s) => s.barberoId === "brb_tono")).toBe(true);
  });

  it("si solo uno está libre, no agrega la lista vacía", async () => {
    h.ocupado = [ocupa("brb_tono", A_LAS_10), ocupa("brb_tiko", A_LAS_10)];
    expect((await consulta())[0]).not.toHaveProperty("otrasAgendas");
  });
});

describe("apartar", () => {
  it("con el barbero elegido, aunque la hora saliera con otro", async () => {
    const r = await reserva("POST", { startUtc: A_LAS_10, agendaId: "brb_tono" });
    expect(r.status).toBe(201);
    expect(r.body.label).toMatch(/10:00 con Toño barber$/);
    expect(h.insertadas).toHaveLength(1);
    expect(h.insertadas[0]).toMatchObject({ barberoId: "brb_tono", source: "ai" });
  });

  it("si el elegido está ocupado no guarda nada y ofrece SUS horarios", async () => {
    const r = await reserva("POST", { startUtc: A_LAS_11, agendaId: "brb_tono" });
    expect(r.status).toBe(409);
    expect(r.body.error!.code).toBe("slot_taken");
    expect(h.insertadas).toHaveLength(0);
    expect(r.body.slots!.length).toBeGreaterThan(0);
    expect(r.body.slots!.every((s) => s.label.endsWith("con Toño barber"))).toBe(true);
    expect(r.body.slots!.map((s) => s.startUtc)).not.toContain(A_LAS_11);
    // Y quedan como la nueva oferta: puede aceptar uno enseguida.
    expect(h.reemplazos.at(-1)!.every((s) => s.barberoId === "brb_tono")).toBe(true);
  });

  it("un barbero que no existe o no está activo no aparta con otro", async () => {
    const r = await reserva("POST", { startUtc: A_LAS_10, agendaId: "brb_otro" });
    expect(r.body.error!.code).toBe("slot_taken");
    expect(h.insertadas).toHaveLength(0);
  });

  it("una hora que nunca se ofreció no se aparta, aunque el barbero esté libre", async () => {
    const r = await reserva("POST", {
      startUtc: "2026-12-01T18:00:00.000Z",
      agendaId: "brb_tono",
    });
    expect(r.body.error!.code).toBe("slot_not_offered");
    expect(h.insertadas).toHaveLength(0);
  });

  it.each([{}, { agendaId: null }])("sin decir con quién (%o), con quien se ofreció", async (extra) => {
    const r = await reserva("POST", { startUtc: A_LAS_10, ...extra });
    expect(r.status).toBe(201);
    expect(h.insertadas[0]).toMatchObject({ barberoId: "brb_pichi" });
  });
});

describe("mover", () => {
  it("la pasa al barbero elegido", async () => {
    const r = await reserva("PATCH", { startUtc: A_LAS_10, agendaId: "brb_tono" });
    expect(r.status).toBe(200);
    expect(r.body.label).toMatch(/con Toño barber$/);
    expect(h.movidas).toHaveLength(1);
    expect(h.movidas[0]).toMatchObject({ barberoId: "brb_tono" });
    expect(h.insertadas).toHaveLength(0);
  });

  it("si está ocupado no la mueve y ofrece los horarios del elegido", async () => {
    const r = await reserva("PATCH", { startUtc: A_LAS_11, agendaId: "brb_tono" });
    expect(r.body.error!.code).toBe("slot_taken");
    expect(h.movidas).toHaveLength(0);
    expect(r.body.slots!.length).toBeGreaterThan(0);
    expect(r.body.slots!.every((s) => s.label.endsWith("con Toño barber"))).toBe(true);
  });

  it("sin decir con quién, con quien se ofreció", async () => {
    await reserva("PATCH", { startUtc: A_LAS_10 });
    expect(h.movidas[0]).toMatchObject({ barberoId: "brb_pichi" });
  });
});
