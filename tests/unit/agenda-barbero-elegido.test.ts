import { getTableName, type SQL, type Table } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería — una cita por venir por persona (abajo, «no duplicar»), y
 * agendar es ver el calendario del barbero que pidió el cliente:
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
  /** Las citas por venir del cliente. */
  suyas: [] as Record<string, unknown>[],
  /** Cuándo escribió el cliente por última vez. */
  ultimo: null as Date | null,
  insertadas: [] as Record<string, unknown>[],
  movidas: [] as Record<string, unknown>[],
  /** A qué cita se le escribió en cada cambio de hora. */
  buscadas: [] as unknown[][],
  ofertas: [] as {
    startUtc: string;
    label: string;
    barberoId?: string | null;
    offeredAt?: Date;
  }[],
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
  const select = (campos?: object) => {
    let tabla = "";
    const c: Record<string, unknown> = {};
    c.from = (t: Table) => {
      tabla = getTableName(t);
      return c;
    };
    let params: unknown[] = [];
    c.where = (w: SQL) => {
      params = new PgDialect().sqlToQuery(w).params;
      return c;
    };
    for (const m of ["orderBy", "leftJoin"]) c[m] = () => c;
    const filas = (conLimite: boolean): unknown[] => {
      if (tabla === "conversation")
        return [{ id: "cv_1", contactId: "ct_1", isTest: false, lastInboundAt: h.ultimo }];
      if (tabla === "contact") return [{ name: "Elena Ruiz" }];
      // Con límite son las citas del cliente (o la que se pide por su id);
      // sin él, lo que ocupa agenda.
      if (tabla === "booking") {
        if (!conLimite || campos) return h.ocupado;
        const suyas = h.suyas.map(cita);
        const pedida = suyas.filter((s) => params.includes(s.id));
        return pedida.length > 0 ? pedida : suyas;
      }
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
          where: (w: SQL) => ({
            returning: async () => {
              if (v.scheduledAt) {
                h.movidas.push(v);
                h.buscadas.push(new PgDialect().sqlToQuery(w).params);
              }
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

/** La cita que el cliente ya tiene: jueves 3 a las 10:00 con pichibarber. */
const LA_SUYA = {};
const LA_DEL_HIJO = {
  id: "bk_hijo",
  scheduledAt: new Date("2026-12-03T17:00:00.000Z"),
  barberoId: "brb_tono",
  notes: "Para: hijo",
};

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
      bookings?: { startUtc: string; label: string; paraQuien: string | null }[];
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
  vi.stubEnv("AGENDA", "on");
  h.ocupado = [ocupa("brb_tono", A_LAS_11)];
  h.suyas = [];
  // Se le ofreció a las 7:58 y contestó a las 7:59.
  h.ultimo = new Date("2026-12-01T13:59:00.000Z");
  h.insertadas.length = 0;
  h.movidas.length = 0;
  h.buscadas.length = 0;
  h.reemplazos.length = 0;
  // Lo que se ofreció en la consulta de todos: las 10 y las 11, con pichibarber.
  h.ofertas = [A_LAS_10, A_LAS_11].map((startUtc) => ({
    startUtc,
    label: "con pichibarber",
    barberoId: "brb_pichi",
    offeredAt: new Date("2026-12-01T13:58:00.000Z"),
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
    expect(r.body.label).toMatch(/10:00 am con Toño barber$/);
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

describe("no duplicar", () => {
  it.each([
    ["la misma hora", { startUtc: A_LAS_10, agendaId: "brb_pichi" }],
    ["otra hora", { startUtc: A_LAS_11, agendaId: "brb_pichi" }],
    ["otro barbero que está libre", { startUtc: A_LAS_10, agendaId: "brb_tono" }],
    ["diciendo que es para el mismo cliente", { startUtc: A_LAS_10, paraQuien: "cliente" }],
    ["con su nombre", { startUtc: A_LAS_10, paraQuien: "Elena" }],
  ])("si ya tiene cita, otro «sí» no aparta otra: %s", async (_caso, cuerpo) => {
    h.suyas = [LA_SUYA];
    const r = await reserva("POST", cuerpo);
    expect(r.status).toBe(409);
    expect(r.body.error!.code).toBe("already_booked");
    // Dice la cita de verdad, con su día, hora y barbero.
    expect(r.body.bookings).toEqual([
      {
        startUtc: "2026-12-03T16:00:00.000Z",
        label: "jueves, 3 de diciembre, 10:00 con pichibarber",
        paraQuien: null,
      },
    ]);
    expect(h.insertadas).toHaveLength(0);
  });

  it("también sin oferta vigente, que es lo que queda después de apartar", async () => {
    h.suyas = [LA_SUYA];
    h.ofertas = [];
    const r = await reserva("POST", { startUtc: A_LAS_10 });
    expect(r.body.error!.code).toBe("already_booked");
  });

  it("la del hijo sí se aparta, y la cita dice para quién es", async () => {
    h.suyas = [LA_SUYA];
    const r = await reserva("POST", { startUtc: A_LAS_10, paraQuien: "mi hijo" });
    expect(r.status).toBe(201);
    expect(h.insertadas).toHaveLength(1);
    expect(h.insertadas[0]).toMatchObject({ notes: "Para: mi hijo" });
  });

  it.each(["hijo", "mi hijo", "Su Hijo", "para mi hijo"])(
    "un segundo «sí» a la del hijo no la repite (%s)",
    async (paraQuien) => {
      h.suyas = [LA_SUYA, LA_DEL_HIJO];
      const r = await reserva("POST", { startUtc: A_LAS_10, paraQuien });
      expect(r.body.error!.code).toBe("already_booked");
      expect(r.body.bookings!.map((b) => b.paraQuien)).toEqual(["hijo"]);
      expect(h.insertadas).toHaveLength(0);
    }
  );

  it("si al repetir la llama de otra forma, tampoco: el cliente no ha visto ese horario", async () => {
    h.suyas = [LA_SUYA, LA_DEL_HIJO];
    // El agente volvió a consultar DESPUÉS del «sí», en este mismo turno.
    h.ofertas = h.ofertas.map((o) => ({ ...o, offeredAt: AHORA }));
    const r = await reserva("POST", { startUtc: A_LAS_10, paraQuien: "Mateo" });
    expect(r.status).toBe(409);
    expect(r.body.error!.code).toBe("offer_not_seen");
    // Los horarios siguen valiendo: si el cliente acepta uno, se aparta.
    expect(r.body.slots).toHaveLength(2);
    expect(h.insertadas).toHaveLength(0);
  });

  it("la primera cita no espera: puede pedir la hora y apartarla de una vez", async () => {
    h.ofertas = h.ofertas.map((o) => ({ ...o, offeredAt: AHORA }));
    expect((await reserva("POST", { startUtc: A_LAS_10 })).status).toBe(201);
    expect(h.insertadas[0]).toMatchObject({ notes: null });
  });

  it("si solo existe la del hijo, la del cliente hay que pedirla diciéndolo", async () => {
    h.suyas = [LA_DEL_HIJO];
    const sin = await reserva("POST", { startUtc: A_LAS_10 });
    expect(sin.body.error!.code).toBe("already_booked");
    const con = await reserva("POST", { startUtc: A_LAS_10, paraQuien: "cliente" });
    expect(con.status).toBe(201);
    expect(h.insertadas[0]).toMatchObject({ notes: null });
  });
});

describe("mover", () => {
  beforeEach(() => {
    h.suyas = [LA_SUYA];
  });

  it("con dos citas y sin decir cuál, no mueve ninguna y dice las dos", async () => {
    h.suyas = [LA_SUYA, LA_DEL_HIJO];
    const r = await reserva("PATCH", { startUtc: A_LAS_10 });
    expect(r.status).toBe(409);
    expect(r.body.error!.code).toBe("which_booking");
    expect(r.body.bookings!.map((b) => b.paraQuien)).toEqual([null, "hijo"]);
    expect(h.movidas).toHaveLength(0);
  });

  it.each([
    ["mi hijo", "bk_hijo"],
    ["cliente", "bk_1"],
  ])("con dos citas mueve la que dijo: %s", async (paraQuien, id) => {
    h.suyas = [LA_SUYA, LA_DEL_HIJO];
    const r = await reserva("PATCH", { startUtc: A_LAS_10, agendaId: "brb_tiko", paraQuien });
    expect(r.status).toBe(200);
    expect(h.movidas).toHaveLength(1);
    expect(h.buscadas.at(-1)).toContain(id);
  });

  it("no mueve la del cliente si pidió mover la de otra persona", async () => {
    const r = await reserva("PATCH", { startUtc: A_LAS_10, paraQuien: "hijo" });
    expect(r.body.error!.code).toBe("which_booking");
    expect(h.movidas).toHaveLength(0);
  });

  it("sin citas, no hay nada que mover", async () => {
    h.suyas = [];
    expect((await reserva("PATCH", { startUtc: A_LAS_10 })).status).toBe(404);
  });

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
