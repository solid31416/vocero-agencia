import { describe, expect, it } from "vitest";
import { etiquetaDia, normalizarTelefono, porDia, reservaSchema, unaPorHora, type HorarioPublico } from "@/lib/reservas";

describe("normalizarTelefono", () => {
  it("10 dígitos de México → 52 + número", () => {
    expect(normalizarTelefono("81 1234 5678")).toBe("528112345678");
    expect(normalizarTelefono("(81) 1234-5678")).toBe("528112345678");
  });
  it("quita el 1 de celular, el 044/045 y el 00 internacional", () => {
    expect(normalizarTelefono("+52 1 81 1234 5678")).toBe("528112345678");
    expect(normalizarTelefono("044 81 1234 5678")).toBe("528112345678");
    expect(normalizarTelefono("045 81 1234 5678")).toBe("528112345678");
    expect(normalizarTelefono("0052 81 1234 5678")).toBe("528112345678");
    expect(normalizarTelefono("+52 81 1234 5678")).toBe("528112345678");
  });
  it("acepta otro país completo", () => {
    expect(normalizarTelefono("+1 415 555 0100")).toBe("14155550100");
  });
  it("rechaza lo que no es un teléfono", () => {
    expect(normalizarTelefono("")).toBeNull();
    expect(normalizarTelefono("hola")).toBeNull();
    expect(normalizarTelefono("12345")).toBeNull();
    expect(normalizarTelefono("52 81 1234")).toBeNull();
    expect(normalizarTelefono("1".repeat(16))).toBeNull();
  });
});

describe("reservaSchema", () => {
  const base = {
    servicioId: "srv_1",
    barberoId: null,
    startUtc: "2026-12-01T17:00:00.000Z",
    nombre: "Juan",
    telefono: "8112345678",
  };
  it("acepta una reserva normal y la trampa vacía por defecto", () => {
    const r = reservaSchema.safeParse(base);
    expect(r.success).toBe(true);
    expect(r.success && r.data.sitio).toBe("");
  });
  it("exige nombre y teléfono válidos", () => {
    expect(reservaSchema.safeParse({ ...base, nombre: "J" }).success).toBe(false);
    expect(reservaSchema.safeParse({ ...base, telefono: "123" }).success).toBe(false);
    expect(reservaSchema.safeParse({ ...base, startUtc: "mañana" }).success).toBe(false);
  });
});

const h = (startUtc: string, dayIso: string, time: string, barbero: string | null): HorarioPublico => ({
  startUtc,
  dayIso,
  time,
  barbero: barbero ? { id: barbero, name: barbero } : null,
});

describe("porDia y unaPorHora", () => {
  const lista = [
    h("2026-12-02T16:00:00.000Z", "2026-12-02", "10:00", "toño"),
    h("2026-12-01T17:00:00.000Z", "2026-12-01", "11:00", "memo"),
    h("2026-12-01T16:00:00.000Z", "2026-12-01", "10:00", "toño"),
    h("2026-12-01T16:00:00.000Z", "2026-12-01", "10:00", "memo"),
  ];
  it("agrupa por día en orden", () => {
    const d = porDia(lista);
    expect(d.map((x) => x.dayIso)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(d[0]!.horas.map((x) => x.time)).toEqual(["10:00", "10:00", "11:00"]);
  });
  it("sin barbero elegido, cada hora una sola vez (con el primero libre)", () => {
    const u = unaPorHora(lista);
    expect(u).toHaveLength(3);
    expect(u.filter((x) => x.startUtc === "2026-12-01T16:00:00.000Z")).toHaveLength(1);
    expect(u.find((x) => x.startUtc === "2026-12-01T16:00:00.000Z")?.barbero?.id).toBe("toño");
  });
  it("no muta la lista original", () => {
    const copia = [...lista];
    porDia(lista);
    expect(lista).toEqual(copia);
  });
});

describe("etiquetaDia", () => {
  it("día corto de la semana y fecha en español", () => {
    const e = etiquetaDia("2026-11-29");
    expect(e.semana.toLowerCase()).toBe("dom");
    expect(e.dia.toLowerCase()).toBe("29 nov");
  });
});
