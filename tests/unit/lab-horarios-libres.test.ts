import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeAvailability } from "@/server/agenda/availability";
import { leerEnVivo, textoDeLibres } from "@/server/lab/hechos";

/**
 * Barbería — el caso de la corrida del 2026-11-30: pidieron a Toño, la consulta
 * de todos salió a nombre de pichibarber, el agente dijo «Toño no tiene huecos»
 * y el juez le dio verde. Aquí la disponibilidad es la de verdad; lo falso es
 * lo que se lee de la base.
 */

const TZ = "America/Mexico_City";
// Lunes 30 de noviembre de 2026, 10:42.
const AHORA = new Date("2026-11-30T16:42:00.000Z");

const ajustes = vi.hoisted(() => ({
  weeklyHours: {
    mon: [{ start: "10:00", end: "20:00" }],
    tue: [{ start: "10:00", end: "20:00" }],
  },
  slotMinutes: 30,
  bufferMinutes: 0,
  minNoticeHours: 1,
  maxDaysAhead: 7,
  timezone: "America/Mexico_City",
}));
const estado = vi.hoisted(() => ({
  barberos: [] as unknown[],
  ocupado: [] as unknown[],
  falla: false,
}));

vi.mock("@/server/agenda/settings", () => ({ getSettings: async () => ajustes }));
vi.mock("@/server/agenda/barberos", () => ({ listBarberos: async () => estado.barberos }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDb: () => ({
    select: () => ({
      from: () => ({
        where: async () => {
          if (estado.falla) throw new Error("sin base");
          return estado.ocupado;
        },
      }),
    }),
  }),
}));

const barbero = (id: string, name: string) => ({
  id,
  name,
  description: null,
  weeklyHours: null,
  active: true,
  position: 0,
});

beforeEach(() => {
  vi.stubEnv("AGENDA", "on");
  estado.falla = false;
  estado.barberos = [
    barbero("b_tono", "Toño barber"),
    barbero("b_pichi", "pichibarber"),
    barbero("b_tiko", "tikobarber"),
  ];
  // La única cita real: Toño, lunes 12:30.
  estado.ocupado = [
    {
      id: "bk_1",
      scheduledAt: new Date("2026-11-30T18:30:00.000Z"),
      durationMinutes: 30,
      barberoId: "b_tono",
    },
  ];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("el barbero que no salía en la consulta de todos", () => {
  it("la consulta de todos no lo muestra aunque tenga lugar; la suya, sí", async () => {
    const rango = { fromISO: "2026-11-30", toISO: "2026-12-01", now: AHORA };
    const todos = await computeAvailability("org_1", rango);
    expect(new Set(todos.map((s) => s.agenda?.name))).toEqual(new Set(["pichibarber"]));

    const suyos = await computeAvailability("org_1", { ...rango, barberoId: "b_tono" });
    expect(suyos.map((s) => s.startUtc)).toContain("2026-11-30T18:00:00.000Z"); // 12:00
    expect(suyos.map((s) => s.startUtc)).not.toContain("2026-11-30T18:30:00.000Z"); // 12:30
  });

  it("quien califica ve lo libre de CADA barbero, sin la hora ocupada", async () => {
    const texto = (await leerEnVivo("org_1", AHORA))!;
    expect(texto).toContain("Barberos con agenda: Toño barber, pichibarber, tikobarber.");
    expect(texto).toContain(
      "- Toño barber: hoy lunes, 30 de noviembre: 12:00, 13:00 a 19:30; mañana martes, 1 de diciembre: 10:00 a 19:30."
    );
    expect(texto).toContain("- pichibarber: hoy lunes, 30 de noviembre: 12:00 a 19:30;");
    expect(texto).toContain("de hoy y los 6 días siguientes");
  });

  it("sin barberos, muestra la agenda del negocio", async () => {
    estado.barberos = [];
    estado.ocupado = [];
    expect(await leerEnVivo("org_1", AHORA)).toContain(
      "- Agenda del negocio: hoy lunes, 30 de noviembre: 12:00 a 19:30;"
    );
  });

  it("si no se pueden leer, conserva la fecha y los barberos", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    estado.falla = true;
    const texto = await leerEnVivo("org_1", AHORA);
    expect(texto).toContain("Barberos con agenda:");
    expect(texto).not.toContain("HORARIOS LIBRES");
  });

  it("sin la agenda, no habla de horarios ni de barberos", async () => {
    vi.stubEnv("AGENDA", "");
    expect(await leerEnVivo("org_1", AHORA)).not.toMatch(/HORARIOS LIBRES|barbero/i);
  });
});

describe("el texto de los horarios libres", () => {
  const opts = { timezone: TZ, ahora: AHORA, dias: 7, pasoMinutos: 30 };

  it("un barbero lleno lo dice", () => {
    expect(textoDeLibres([{ nombre: "Toño", inicios: [] }], opts)).toContain(
      "- Toño: sin lugar en estos días."
    );
  });

  it("no junta horas que no van seguidas, y respeta el descanso entre citas", () => {
    const inicios = ["2026-11-30T18:00:00.000Z", "2026-11-30T18:40:00.000Z", "2026-11-30T20:00:00.000Z"];
    expect(textoDeLibres([{ nombre: "Toño", inicios }], opts)).toContain("12:00, 12:40, 14:00.");
    expect(textoDeLibres([{ nombre: "Toño", inicios }], { ...opts, pasoMinutos: 40 })).toContain(
      "12:00 a 12:40, 14:00."
    );
  });
});
