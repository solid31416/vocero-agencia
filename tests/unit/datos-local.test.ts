import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería — los datos del local: qué se acepta, qué texto le llega al agente
 * y que el juez del Laboratorio reciba lo mismo. Los lectores son falsos:
 * interesa cómo se arma el conocimiento.
 */

const leido = vi.hoisted(() => ({
  local: null as unknown,
  falla: false,
  servicios: [] as unknown[],
  filas: [] as unknown[],
  barberos: [] as { name: string; description?: string | null }[],
}));

vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const db = {
    select: () => ({ from: () => ({ where: () => ({ limit: () => Promise.resolve(leido.filas) }) }) }),
  };
  return { ...real, getDb: () => db };
});
vi.mock("@/server/barberia/local", () => ({
  leerDatosLocal: async () => {
    if (leido.falla) throw new Error("sin tabla");
    return leido.local;
  },
}));
vi.mock("@/server/agenda/barberos", () => ({ listBarberos: async () => leido.barberos }));
vi.mock("@/server/agenda/servicios", async (original) => ({
  ...(await original<typeof import("@/server/agenda/servicios")>()),
  listServicios: async () => leido.servicios,
}));

import { DATOS_LOCAL_VACIOS, datosLocalSchema, MAX_LOCAL, textoDeLocal, tieneDatosLocal } from "@/lib/datos-local";
import { armarConocimiento } from "@/server/bot/profile";
import { conocimientoDelNegocio, textoDeBarberos, textoDeHorario } from "@/server/barberia/conocimiento";

const SERVICIO = { name: "Corte", priceCents: 20000, durationMinutes: 30, description: null, active: true };

describe("lo que se acepta", () => {
  it("todo vacío es válido: el paso es opcional", () => {
    expect(datosLocalSchema.parse(DATOS_LOCAL_VACIOS)).toEqual(DATOS_LOCAL_VACIOS);
    expect(tieneDatosLocal(DATOS_LOCAL_VACIOS)).toBe(false);
  });

  it("recorta espacios y ordena las formas de pago sin repetir", () => {
    const r = datosLocalSchema.parse({
      ...DATOS_LOCAL_VACIOS,
      direccion: "  Calle 1  ",
      formasPago: ["transferencia", "efectivo", "efectivo"],
    });
    expect(r.direccion).toBe("Calle 1");
    expect(r.formasPago).toEqual(["efectivo", "transferencia"]);
  });

  it("solo espacios no cuenta como dato", () => {
    expect(tieneDatosLocal({ ...DATOS_LOCAL_VACIOS, reglas: "   " })).toBe(false);
  });

  it.each(["javascript:alert(1)", "http://maps.google.com", "por el parque"])("rechaza el link %s", (mapa) => {
    const r = datosLocalSchema.safeParse({ ...DATOS_LOCAL_VACIOS, mapa });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/https/);
  });

  it("acepta un link https y rechaza textos demasiado largos", () => {
    expect(datosLocalSchema.safeParse({ ...DATOS_LOCAL_VACIOS, mapa: "https://maps.app.goo.gl/x" }).success).toBe(true);
    expect(
      datosLocalSchema.safeParse({ ...DATOS_LOCAL_VACIOS, reglas: "x".repeat(MAX_LOCAL.reglas + 1) }).success
    ).toBe(false);
  });
});

describe("el texto para el agente", () => {
  it("sin datos no hay texto", () => {
    expect(textoDeLocal(DATOS_LOCAL_VACIOS)).toBeNull();
  });

  it("solo salen los campos llenos", () => {
    const texto = textoDeLocal({ ...DATOS_LOCAL_VACIOS, direccion: "Calle 1", formasPago: ["efectivo", "tarjeta"] })!;
    expect(texto).toContain("- Dirección: Calle 1");
    expect(texto).toContain("efectivo, tarjeta");
    expect(texto).not.toContain("Estacionamiento");
    expect(texto).not.toContain("Reglas");
  });

  it("el horario dice los días cerrados y los cortes de mediodía", () => {
    const texto = textoDeHorario({
      tue: [
        { start: "10:00", end: "14:00" },
        { start: "16:00", end: "20:00" },
      ],
    })!;
    expect(texto).toContain("- Lunes: cerrado");
    expect(texto).toContain("- Martes: 10:00 a 14:00 y 16:00 a 20:00");
    expect(textoDeHorario({})).toBeNull();
  });
});

describe("el conocimiento completo (agente y juez)", () => {
  const kb = [{ kind: "block", content: "Aceptamos mascotas." }] as unknown as Parameters<typeof armarConocimiento>[0];

  beforeEach(() => {
    vi.stubEnv("AGENDA", "on");
    leido.local = DATOS_LOCAL_VACIOS;
    leido.falla = false;
    leido.servicios = [];
    leido.filas = [];
    leido.barberos = [];
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("«vacío» solo sale cuando de verdad no hay nada", () => {
    expect(armarConocimiento([], null)).toBe("(knowledge base vacío)");
    expect(armarConocimiento([], "Servicios: Corte")).toBe("Servicios: Corte");
    expect(armarConocimiento(kb, "Servicios: Corte")).toBe("Aceptamos mascotas.\n\nServicios: Corte");
  });

  it("junta datos del local y servicios", async () => {
    leido.local = { ...DATOS_LOCAL_VACIOS, direccion: "Calle 1" };
    leido.servicios = [SERVICIO];
    const texto = (await conocimientoDelNegocio("org_1"))!;
    expect(texto).toContain("- Dirección: Calle 1");
    expect(texto).toContain("- Corte:");
  });

  it("no da por bueno el horario de fábrica; el guardado sí sale", async () => {
    expect(await conocimientoDelNegocio("org_1")).toBeNull();
    leido.filas = [{ organizationId: "org_1", weeklyHours: { sat: [{ start: "10:00", end: "15:00" }] } }];
    expect(await conocimientoDelNegocio("org_1")).toContain("- Sábado: 10:00 a 15:00");
  });

  it("con varios barberos, dice cómo saber si el que pidieron tiene lugar", async () => {
    leido.barberos = [{ name: "Toño" }, { name: "Beto" }];
    const texto = (await conocimientoDelNegocio("org_1"))!;
    expect(texto).toContain("Barberos: Toño, Beto.");
    expect(texto).toMatch(/CON EL NOMBRE de ese barbero.*NO significa que esté ocupado/);
  });

  it("con uno o ninguno no hay de dónde escoger: no sale", () => {
    expect(textoDeBarberos([])).toBeNull();
    expect(textoDeBarberos([{ name: "Toño", description: "Fades" }])).toBeNull();
  });

  it("recomienda solo con lo que el dueño escribió de cada barbero", async () => {
    leido.barberos = [
      { name: "Toño", description: "  Fade y barba " },
      { name: "Beto", description: null },
      { name: "Luis", description: "   " },
    ];
    const texto = (await conocimientoDelNegocio("org_1"))!;
    expect(texto).toContain("- Toño: Fade y barba\n");
    expect(texto).not.toMatch(/- (Beto|Luis):/);
    expect(texto).toMatch(/recomienda SOLO con estos datos.*de quien no tenga datos, no supongas nada/);
  });

  it("sin datos de ninguno, lo dice en vez de inventar", () => {
    const texto = textoDeBarberos([{ name: "Toño" }, { name: "Beto", description: "" }])!;
    expect(texto).toMatch(/No hay datos del estilo.*sin inventar especialidades/);
    expect(texto).not.toContain("Qué atiende cada uno");
  });

  it("si fallan los datos del local, el agente conserva sus precios", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    leido.falla = true;
    leido.servicios = [SERVICIO];
    const texto = await conocimientoDelNegocio("org_1");
    expect(texto).toContain("- Corte:");
    expect(texto).not.toContain("Datos del local");
  });

  it("sin agenda no lee los datos del local", async () => {
    vi.stubEnv("AGENDA", "");
    leido.local = { ...DATOS_LOCAL_VACIOS, direccion: "Calle 1" };
    expect(await conocimientoDelNegocio("org_1")).toBeNull();
  });
});
