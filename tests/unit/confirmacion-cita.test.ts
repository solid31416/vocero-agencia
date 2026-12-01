import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DATOS_LOCAL_VACIOS } from "@/lib/datos-local";

/**
 * Barbería — la confirmación completa: qué dice, cuándo sustituye a la frase
 * fija de Nea y que, pase lo que pase, el cliente reciba respuesta.
 */

const { getDb, envios, guardados, leido } = vi.hoisted(() => ({
  getDb: vi.fn(),
  envios: [] as { text: string }[],
  guardados: [] as { text: string }[],
  leido: { local: null as unknown, falla: false },
}));

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDb,
}));
vi.mock("@/server/agenda/settings", async (original) => ({
  ...(await original<typeof import("@/server/agenda/settings")>()),
  getSettings: async () => ({ timezone: "America/Mexico_City" }),
}));
vi.mock("@/server/barberia/local", () => ({
  leerDatosLocal: async () => {
    if (leido.falla) throw new Error("sin tabla");
    return leido.local;
  },
}));
vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_1",
}));
vi.mock("@/server/inbox/send", () => ({
  SendError: class SendError extends Error {},
  sendText: async (p: { text: string }) => {
    envios.push(p);
    return { messageId: "msg_1" };
  },
}));
vi.mock("@/server/lab/sandbox", () => ({
  guardarRespuestaDePrueba: async (p: { text: string }) => {
    guardados.push(p);
    return { messageId: "msg_2" };
  },
}));

import { POST } from "@/app/api/bot/messages/route";
import {
  completarConfirmacion,
  textoDeConfirmacion,
  TITULO_CONFIRMACION,
} from "@/server/barberia/confirmacion";

const ZONA = "America/Mexico_City";
const AHORA = new Date("2026-11-30T18:31:00.000Z");
const NEA = "Listo, tu cita quedó confirmada para mañana martes, 1 de diciembre, 10:00 con Toño barber. 🎉";
const CITA = {
  cuando: new Date("2026-12-01T16:00:00.000Z"),
  creada: new Date("2026-11-30T18:30:58.000Z"),
  nombre: "Elena Ruiz",
  barbero: "Toño barber",
  notas: null as string | null,
};
const LOCAL = {
  ...DATOS_LOCAL_VACIOS,
  direccion: "Calle 1",
  mapa: "https://maps.app.goo.gl/x",
  reglas: "Llega 5 minutos antes.",
};

/** Una base que contesta en orden y guarda cada WHERE, ya como SQL. */
function baseCon(...respuestas: unknown[][]) {
  const wheres: { sql: string; params: unknown[] }[] = [];
  getDb.mockReturnValue({
    select: () => {
      const filas = respuestas.shift() ?? [];
      const c: Record<string, unknown> = {};
      for (const m of ["from", "leftJoin", "orderBy", "limit"]) c[m] = () => c;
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

const completar = (text = NEA, channel = "whatsapp") =>
  completarConfirmacion({ organizationId: "org_1", conversationId: "cv_1", channel, text, ahora: AHORA });

beforeEach(() => {
  getDb.mockReset();
  envios.length = 0;
  guardados.length = 0;
  leido.local = LOCAL;
  leido.falla = false;
  vi.stubEnv("AGENDA", "on");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("la cita de otra persona dice para quién es", async () => {
  baseCon([{ ...CITA, notas: "Para: mi hijo\nCon tijera" }], []);
  expect(await completar()).toContain("👤 *Nombre:* Elena\n👥 *Para:* mi hijo\n💈 *Barbero:*");
  baseCon([CITA], []);
  expect(await completar()).not.toContain("*Para:*");
});

describe("lo que dice", () => {
  const base = { nombre: CITA.nombre, barbero: CITA.barbero, cuando: CITA.cuando, zona: ZONA };

  it("trae los datos de la cita y del local, en la hora del negocio", () => {
    const texto = textoDeConfirmacion({ ...base, local: LOCAL });
    expect(texto.startsWith(TITULO_CONFIRMACION)).toBe(true);
    expect(texto).toContain("👤 *Nombre:* Elena\n💈 *Barbero:* Toño barber\n📅 *Fecha:* martes, 1 de diciembre\n⏰ *Hora:* 10:00");
    expect(texto).toContain("📍 Calle 1\n🗺️ Mapa: https://maps.app.goo.gl/x");
    expect(texto).toContain("📌 *Antes de venir:* Llega 5 minutos antes.");
    expect(texto.endsWith("¡Te esperamos! 😊")).toBe(true);
  });

  it("no dice «mañana»: el cliente lo puede leer otro día", () => {
    expect(textoDeConfirmacion({ ...base, local: LOCAL })).not.toMatch(/mañana|hoy/);
  });

  it("lo que falta no sale: ni renglones vacíos ni el teléfono como nombre", () => {
    const texto = textoDeConfirmacion({
      ...base,
      nombre: "5210000000000",
      barbero: null,
      local: DATOS_LOCAL_VACIOS,
    });
    expect(texto).not.toMatch(/Nombre|Barbero|💈|👤|📍|Mapa|Antes de venir|521|null|undefined|\n{3}/);
    expect(texto).toContain("*Fecha:* martes, 1 de diciembre");
  });

  it("no adivina servicio, duración ni precio", () => {
    expect(textoDeConfirmacion({ ...base, local: LOCAL })).not.toMatch(/Servicio|Duración|Total|\$/);
  });
});

describe("cuándo sustituye a la frase de Nea", () => {
  it("en su primera respuesta después de apartar", async () => {
    const wheres = baseCon([CITA], []);
    const texto = await completar();
    expect(texto).toContain("*Barbero:* Toño barber");
    expect(texto).not.toContain("Listo, tu cita");
    // La cita: de esta conversación, del agente, activa y recién creada.
    expect(wheres[0]!.params).toEqual(
      expect.arrayContaining(["org_1", "cv_1", "session", "ai", "agendada"])
    );
    expect(wheres[0]!.sql).toMatch(/"booking"\."created_at" >= /);
    // El envío fallido no cuenta como respuesta: el reintento sale completo.
    expect(wheres[1]!.params).toEqual(expect.arrayContaining(["org_1", "cv_1", "out", "failed"]));
    expect(wheres[1]!.sql).toMatch(/"message"\."status" <> /);
  });

  it("conserva lo que Nea agregó después, como un enlace", async () => {
    baseCon([CITA], []);
    const texto = await completar(`${NEA}\n\nEnlace de la reunión: https://x.mx/1`);
    expect(texto.endsWith("\n\nEnlace de la reunión: https://x.mx/1")).toBe(true);
  });

  it("si ya contestó después de apartar, no repite los datos", async () => {
    baseCon([CITA], [{ id: "msg_0" }]);
    expect(await completar()).toBe(NEA);
  });

  it("sin una cita recién apartada, no toca el mensaje", async () => {
    baseCon([]);
    expect(await completar()).toBe(NEA);
  });

  it.each([
    ["otro texto", "¿Te aparto el martes a las 10:00?", "whatsapp"],
    ["la frase a la mitad", `Claro. ${NEA}`, "whatsapp"],
    ["otro canal", NEA, "instagram"],
  ])("%s: ni siquiera consulta la base", async (_caso, text, channel) => {
    expect(await completar(text, channel)).toBe(text);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("sin la agenda, tampoco", async () => {
    vi.stubEnv("AGENDA", "");
    expect(await completar()).toBe(NEA);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("si algo no se puede leer, sale la de Nea", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    baseCon([CITA], []);
    leido.falla = true;
    expect(await completar()).toBe(NEA);
    getDb.mockImplementation(() => {
      throw new Error("sin base");
    });
    expect(await completar()).toBe(NEA);
    expect(error).toHaveBeenCalledTimes(2);
  });
});

describe("POST /api/bot/messages", () => {
  const manda = (text: string) =>
    POST(
      new Request("http://localhost/api/bot/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: "cv_1", text }),
      })
    );
  const conv = (isTest: boolean) => ({ aiEnabled: true, handoffAt: null, isTest, channel: "whatsapp" });

  it("manda UN solo mensaje, ya completo", async () => {
    baseCon([conv(false)], [CITA], []);
    expect((await manda(NEA)).status).toBe(200);
    expect(envios).toHaveLength(1);
    expect(envios[0]!.text).toContain(TITULO_CONFIRMACION);
    expect(guardados).toHaveLength(0);
  });

  it("en el Laboratorio guarda el mismo mensaje y no envía nada", async () => {
    baseCon([conv(true)], [CITA], []);
    expect((await manda(NEA)).status).toBe(200);
    expect(guardados[0]!.text).toContain(TITULO_CONFIRMACION);
    expect(envios).toHaveLength(0);
  });

  it("cualquier otra respuesta sale tal cual", async () => {
    baseCon([conv(false)]);
    await manda("¿Con qué barbero?");
    expect(envios[0]!.text).toBe("¿Con qué barbero?");
  });
});
