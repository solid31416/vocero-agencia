import { getTableName, type SQL, type Table } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería — el agente cancela la cita que el cliente confirmó, y ninguna otra.
 *
 * Primero se pregunta cuál sería (sin cambiar nada) y, con esa respuesta, se
 * cancela. La ruta y el servicio son los de verdad; lo falso es la base, que
 * aplica las condiciones del UPDATE que importan aquí.
 */

// Martes 1 de diciembre de 2026, 08:00 en Ciudad de México.
const AHORA = new Date("2026-12-01T14:00:00.000Z");
const A_LAS_10 = "2026-12-01T16:00:00.000Z";
const A_LAS_11 = "2026-12-01T17:00:00.000Z";

type Cita = Record<string, unknown> & { id: string; scheduledAt: Date; status: string };

const h = vi.hoisted(() => ({
  citas: [] as unknown[],
  conv: { contactId: "ct_1", isTest: false },
  /** Lo que el equipo hace justo entre la lectura y el UPDATE. */
  antesDeGuardar: null as (() => void) | null,
  sinOfertas: 0,
  borradas: [] as string[],
  avisos: [] as unknown[],
  agenda: true,
  llave: true,
}));

const citas = () => h.citas as Cita[];

vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const consulta = (w: SQL) => new PgDialect().sqlToQuery(w);
  const select = () => {
    let tabla = "";
    let params: unknown[] = [];
    const c: Record<string, unknown> = {};
    c.from = (t: Table) => {
      tabla = getTableName(t);
      return c;
    };
    c.where = (w: SQL) => {
      params = consulta(w).params;
      return c;
    };
    c.orderBy = () => c;
    c.limit = async () => {
      if (tabla === "conversation") return [h.conv];
      if (tabla === "contact") return [{ name: "Elena Ruiz" }];
      const todas = h.citas as Cita[];
      const porId = todas.filter((x) => params.includes(x.id));
      if (porId.length > 0) return porId.map((x) => ({ ...x }));
      // Las citas por venir de este cliente.
      return todas
        .filter(
          (x) =>
            x.contactId === h.conv.contactId &&
            x.status === "agendada" &&
            x.kind === "session" &&
            x.isTest === h.conv.isTest &&
            x.scheduledAt.getTime() >= Date.now()
        )
        .map((x) => ({ ...x }));
    };
    return c;
  };
  return {
    ...real,
    getDb: () => ({
      select,
      update: () => ({
        set: (v: object) => ({
          where: (w: SQL) => ({
            returning: async () => {
              h.antesDeGuardar?.();
              const { sql, params } = consulta(w);
              // Sin estas condiciones se cancelaría otra cita u otra hora.
              for (const campo of ["organization_id", '"id"', "status", "scheduled_at"]) {
                expect(sql).toContain(campo);
              }
              const en = params.map((p) => new Date(String(p)).getTime());
              const cita = (h.citas as Cita[]).find(
                (x) =>
                  params.includes(x.id) &&
                  params.includes("org_1") &&
                  params.includes(x.status) &&
                  en.includes(x.scheduledAt.getTime()) &&
                  x.scheduledAt.getTime() >= Date.now()
              );
              if (!cita) return [];
              Object.assign(cita, v);
              return [{ ...cita }];
            },
          }),
        }),
      }),
    }),
  };
});
vi.mock("@/server/agenda/settings", async (original) => ({
  ...(await original<typeof import("@/server/agenda/settings")>()),
  getSettings: async () => ({ timezone: "America/Mexico_City", connector: "google" }),
}));
vi.mock("@/server/agenda/barberos", () => ({
  listBarberos: async () => [
    { id: "brb_pichi", name: "pichibarber" },
    { id: "brb_tono", name: "Toño barber" },
  ],
}));
vi.mock("@/server/agenda/offers", async (original) => ({
  ...(await original<typeof import("@/server/agenda/offers")>()),
  clearOffers: async () => {
    h.sinOfertas += 1;
  },
}));
vi.mock("@/server/agenda/connectors", () => ({
  bindConnector: async () => ({
    deleteMeeting: async (ref: string) => {
      h.borradas.push(ref);
    },
  }),
  markConnectorAuthError: async () => {},
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => h.agenda,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => (h.llave ? null : new Response(null, { status: 401 })),
  resolveInstanceOrg: async () => "org_1",
}));
vi.mock("@/server/events/bus", () => ({
  publish: (_org: string, e: unknown) => h.avisos.push(e),
}));

import { POST } from "@/app/api/bot/bookings/cancel/route";

const cita = (v: object = {}): Cita => ({
  id: "bk_suya",
  organizationId: "org_1",
  kind: "session",
  status: "agendada",
  contactId: "ct_1",
  conversationId: "cv_1",
  scheduledAt: new Date(A_LAS_10),
  durationMinutes: 30,
  barberoId: "brb_pichi",
  connector: "google",
  externalRef: "ev_1",
  isTest: false,
  notes: null,
  ...v,
});
const delHijo = () =>
  cita({
    id: "bk_hijo",
    scheduledAt: new Date(A_LAS_11),
    barberoId: "brb_tono",
    externalRef: "ev_2",
    notes: "Para: hijo",
  });

async function cancela(cuerpo: object = {}) {
  const res = await POST(
    new Request("http://localhost/api/bot/bookings/cancel", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: "cv_1", ...cuerpo }),
    })
  );
  const texto = await res.text();
  return {
    status: res.status,
    body: (texto ? JSON.parse(texto) : null) as {
      cancelled?: boolean;
      booking?: { id: string; startUtc: string; label: string; paraQuien: string | null };
      error?: { code: string };
      bookings?: { startUtc: string; paraQuien: string | null }[];
    } | null,
  };
}
const confirma = (bookingId = "bk_suya", startUtc = A_LAS_10) =>
  cancela({ confirmed: { bookingId, startUtc } });

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA, toFake: ["Date"] });
  h.citas = [cita()];
  h.conv = { contactId: "ct_1", isTest: false };
  h.antesDeGuardar = null;
  h.sinOfertas = 0;
  h.borradas.length = 0;
  h.avisos.length = 0;
  h.agenda = true;
  h.llave = true;
});
afterEach(() => vi.useRealTimers());

describe("antes de confirmar", () => {
  it("dice cuál sería, con sus datos, y no cambia nada", async () => {
    const r = await cancela();
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      cancelled: false,
      booking: {
        id: "bk_suya",
        startUtc: A_LAS_10,
        label: "hoy martes, 1 de diciembre, 10:00 con pichibarber",
        paraQuien: null,
      },
    });
    expect(citas()[0]!.status).toBe("agendada");
    expect(h.sinOfertas).toBe(0);
    expect(h.avisos).toEqual([]);
  });

  it("con dos y sin decir cuál, no elige", async () => {
    h.citas = [cita(), delHijo()];
    const r = await cancela();
    expect(r.status).toBe(409);
    expect(r.body!.error!.code).toBe("which_booking");
    expect(r.body!.bookings!.map((b) => b.paraQuien)).toEqual([null, "hijo"]);
  });

  it.each([
    ["mi hijo", "bk_hijo"],
    ["cliente", "bk_suya"],
    ["Elena", "bk_suya"],
  ])("con dos, es la de quien dijo: %s", async (paraQuien, id) => {
    h.citas = [cita(), delHijo()];
    expect((await cancela({ paraQuien })).body!.booking!.id).toBe(id);
  });

  it("si pide la de otra persona que no tiene, no ofrece la suya", async () => {
    expect((await cancela({ paraQuien: "hijo" })).body!.error!.code).toBe("which_booking");
  });

  it("sin citas por venir, 404", async () => {
    h.citas = [cita({ scheduledAt: new Date("2026-12-01T13:00:00.000Z") })];
    const r = await cancela();
    expect(r.status).toBe(404);
    expect(r.body!.error!.code).toBe("not_found");
  });
});

describe("con la confirmación", () => {
  it("cancela esa, anota quién fue y borra el evento del calendario externo", async () => {
    h.citas = [cita(), delHijo()];
    const r = await confirma("bk_hijo", A_LAS_11);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      cancelled: true,
      booking: { id: "bk_hijo", paraQuien: "hijo" },
    });
    expect(citas().map((c) => c.status)).toEqual(["agendada", "cancelada"]);
    expect(citas()[1]!.notes).toBe(
      "Para: hijo\nCancelada por el agente, a petición del cliente."
    );
    expect(h.borradas).toEqual(["ev_2"]);
    expect(h.sinOfertas).toBe(1);
    expect(h.avisos).toEqual([{ type: "booking.updated", data: { bookingId: "bk_hijo" } }]);
  });

  it("repetirla no falla ni vuelve a hacer nada", async () => {
    await confirma();
    const otra = await confirma();
    expect(otra.status).toBe(200);
    expect(otra.body!.cancelled).toBe(true);
    expect(citas()[0]!.notes).toBe("Cancelada por el agente, a petición del cliente.");
    expect(h.borradas).toHaveLength(1);
    expect(h.avisos).toHaveLength(1);
  });

  it("si el equipo la movió después de preguntar, no la cancela y dice cómo quedó", async () => {
    h.citas = [cita({ scheduledAt: new Date(A_LAS_11) })];
    const r = await confirma("bk_suya", A_LAS_10);
    expect(r.status).toBe(409);
    expect(r.body!.error!.code).toBe("booking_changed");
    expect(r.body!.bookings!.map((b) => b.startUtc)).toEqual([A_LAS_11]);
    expect(citas()[0]!.status).toBe("agendada");
    expect(h.borradas).toEqual([]);
  });

  it("aunque la mueva justo antes de guardar", async () => {
    h.antesDeGuardar = () => {
      citas()[0]!.scheduledAt = new Date(A_LAS_11);
    };
    expect((await confirma()).body!.error!.code).toBe("booking_changed");
    expect(citas()[0]!.status).toBe("agendada");
  });

  it.each([
    ["de otro cliente", { contactId: "ct_2" }],
    ["de prueba, desde un chat real", { isTest: true }],
    ["un bloqueo de la agenda", { kind: "block" }],
  ])("no toca la que no es suya: %s", async (_caso, v) => {
    h.citas = [cita(v)];
    const r = await confirma();
    expect(r.status).toBe(404);
    expect(citas()[0]!.status).toBe("agendada");
  });

  it.each(["realizada", "no_show"])("ni una que el equipo ya cerró: %s", async (status) => {
    h.citas = [cita({ status })];
    expect((await confirma()).status).toBe(409);
    expect(citas()[0]!.status).toBe(status);
  });

  it("ni una que ya empezó", async () => {
    const hace = "2026-12-01T13:30:00.000Z";
    h.citas = [cita({ scheduledAt: new Date(hace) })];
    expect((await confirma("bk_suya", hace)).status).toBe(409);
    expect(citas()[0]!.status).toBe("agendada");
  });

  it("en una prueba, solo las de esa prueba; y el calendario externo no se toca", async () => {
    h.conv = { contactId: "ct_1", isTest: true };
    h.citas = [cita({ isTest: true, conversationId: "cv_otra" })];
    expect((await confirma()).status).toBe(404);
    h.citas = [cita({ isTest: true })];
    expect((await confirma()).body!.cancelled).toBe(true);
    expect(h.borradas).toEqual([]);
  });
});

describe("la puerta", () => {
  it("con la agenda apagada, 404 vacío", async () => {
    h.agenda = false;
    expect(await cancela()).toEqual({ status: 404, body: null });
  });

  it("sin la llave, 401", async () => {
    h.llave = false;
    expect((await confirma()).status).toBe(401);
    expect(citas()[0]!.status).toBe("agendada");
  });

  it("una confirmación a medias no cancela", async () => {
    const r = await cancela({ confirmed: { bookingId: "bk_suya" } });
    expect(r.status).toBe(422);
    expect(citas()[0]!.status).toBe("agendada");
  });
});
