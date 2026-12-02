import { describe, expect, it } from "vitest";
import { textoDeCambio } from "@/lib/aviso-cita";
import { respuestaDeBotonViejo } from "@/lib/recordatorios";
import { telefonoCompleto, telefonoConPais } from "@/lib/telefono";
import { esHoraDeEscribir } from "@/lib/vuelve";
import { desdeCuando } from "@/server/agenda/availability";
import { fallido, omitido, rechazadoPorMeta } from "@/server/barberia/avisos";
import { notasDeCancelada, notasDeReabierta } from "@/server/barberia/cancelacion";
import { SendError } from "@/server/inbox/send";
import { TemplateError } from "@/server/whatsapp/templates";

const ZONA = "America/Mexico_City"; // UTC-6 todo el año

describe("reintentar un aviso", () => {
  it("sí, cuando es seguro que no salió y puede cambiar", () => {
    expect(fallido(new SendError("not_connected", "x")).reintentar).toBe(true);
    expect(fallido(new SendError("reconnect_required", "x")).reintentar).toBe(true);
    expect(fallido(new TemplateError("invalid", "x")).reintentar).toBe(true);
    expect(fallido(new SendError("meta_error", "x", { metaCode: 130429 })).reintentar).toBe(true);
    expect(omitido("sin plantilla").reintentar).toBe(true);
  });
  it("no, si quizá salió o si Meta lo rechazó para siempre", () => {
    expect(fallido(new SendError("meta_unavailable", "x", { metaCode: 2 })).reintentar).toBe(false);
    expect(fallido(new SendError("meta_error", "Meta no devolvió ID de mensaje")).reintentar).toBe(false);
    expect(fallido(new SendError("meta_error", "x", { metaCode: 131026 })).reintentar).toBe(false);
    expect(fallido(new Error("la base falló al guardarlo")).reintentar).toBe(false);
  });
  it("de botones a texto solo si Meta contestó que no", () => {
    expect(rechazadoPorMeta(new SendError("meta_error", "x", { metaCode: 131009 }))).toBe(true);
    expect(rechazadoPorMeta(new SendError("meta_error", "sin id"))).toBe(false);
    expect(rechazadoPorMeta(new SendError("meta_unavailable", "x", { metaCode: 2 }))).toBe(false);
  });
});

describe("el botón de un recordatorio viejo", () => {
  const ahora = new Date("2026-12-01T16:00:00Z");
  const citaEn = new Date("2026-12-02T18:00:00Z");
  it("vale si la cita sigue igual", () => {
    expect(respuestaDeBotonViejo({ status: "agendada", scheduledAt: citaEn }, citaEn, ahora)).toBeNull();
  });
  it("no vale si se movió, se cerró, se canceló o ya pasó", () => {
    const movida = new Date("2026-12-03T18:00:00Z");
    expect(respuestaDeBotonViejo({ status: "agendada", scheduledAt: movida }, citaEn, ahora)).toContain("otro horario");
    expect(respuestaDeBotonViejo({ status: "realizada", scheduledAt: citaEn }, citaEn, ahora)).toContain("no está activa");
    expect(respuestaDeBotonViejo({ status: "cancelada", scheduledAt: citaEn }, citaEn, ahora)).toContain("cancelada");
    expect(respuestaDeBotonViejo({ status: "agendada", scheduledAt: citaEn }, citaEn, citaEn)).toContain("no está activa");
  });
});

describe("«Vuelve» sale dos veces al día", () => {
  it("de 10:00 a 10:59 y de 17:00 a 17:59, hora del negocio", () => {
    expect(esHoraDeEscribir(new Date("2026-12-01T15:59:00Z"), ZONA)).toBe(false); // 9:59
    expect(esHoraDeEscribir(new Date("2026-12-01T16:00:00Z"), ZONA)).toBe(true); // 10:00
    expect(esHoraDeEscribir(new Date("2026-12-01T16:59:00Z"), ZONA)).toBe(true); // 10:59
    expect(esHoraDeEscribir(new Date("2026-12-01T17:00:00Z"), ZONA)).toBe(false); // 11:00
    expect(esHoraDeEscribir(new Date("2026-12-01T22:59:00Z"), ZONA)).toBe(false); // 16:59
    expect(esHoraDeEscribir(new Date("2026-12-01T23:00:00Z"), ZONA)).toBe(true); // 17:00
    expect(esHoraDeEscribir(new Date("2026-12-02T00:00:00Z"), ZONA)).toBe(false); // 18:00
  });
});

describe("teléfono capturado a mano", () => {
  it("con 10 dígitos pone el 52; con «+» respeta el código", () => {
    expect(telefonoConPais("811 234 5678")).toBe("528112345678");
    expect(telefonoConPais("52 811 234 5678")).toBe("528112345678");
    expect(telefonoConPais("+1 305 555 0100")).toBe("13055550100");
  });
  it("incompleto no pasa", () => {
    expect(telefonoCompleto("811 234 5678")).toBe(true);
    expect(telefonoCompleto("811 234")).toBe(false);
    expect(telefonoCompleto("011 811 234 5678")).toBe(false);
  });
});

describe("desde cuándo se puede agendar", () => {
  const now = new Date("2026-12-01T18:10:00Z");
  it("el cliente respeta la anticipación; el equipo, no", () => {
    const s = { minNoticeHours: 1, slotMinutes: 30 };
    expect(desdeCuando(s, now, false)).toEqual({ now, minNoticeHours: 1 });
    const equipo = desdeCuando(s, now, true);
    expect(equipo.minNoticeHours).toBe(0);
    // El turno de las 18:00 sigue en curso; el de las 17:40 ya terminó.
    expect(equipo.now.getTime()).toBeLessThanOrEqual(new Date("2026-12-01T18:00:00Z").getTime());
    expect(equipo.now.getTime()).toBeGreaterThan(new Date("2026-12-01T17:40:00Z").getTime());
  });
});

describe("aviso al cliente por un cambio del equipo", () => {
  const cita = {
    cliente: "Luis Pérez",
    paraQuien: null,
    cuando: new Date("2026-12-02T18:00:00Z"),
    barbero: "Toño",
  };
  it("dice qué pasó y con quién", () => {
    const movida = textoDeCambio("movida", cita, ZONA);
    expect(movida).toContain("Hola, Luis. Cambiamos tu cita");
    expect(movida).toContain("con Toño");
    expect(textoDeCambio("cancelada", { ...cita, paraQuien: "Beto" }, ZONA)).toContain(
      "Cancelamos la cita para Beto"
    );
  });
});

describe("deshacer una cancelación", () => {
  it("quita la nota del agente y conserva las demás", () => {
    expect(notasDeReabierta(notasDeCancelada("Para: hijo"))).toBe("Para: hijo");
    expect(notasDeReabierta(notasDeCancelada(null))).toBeNull();
    expect(notasDeReabierta(null)).toBeNull();
  });
});
