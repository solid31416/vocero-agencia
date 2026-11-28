import { describe, expect, it } from "vitest";
import {
  libresPorBarbero,
  settingsDeBarbero,
  type BusyInterval,
} from "@/server/agenda/availability";
import { labelConBarbero } from "@/server/agenda/etiqueta";
import { textoDeServicios, type Servicio } from "@/server/agenda/servicios";
import type { CalendarSettings } from "@/server/agenda/settings";
import { resumenHorario } from "@/components/settings/horario-semanal";

/**
 * Barbería — una agenda por barbero con un solo WhatsApp.
 *
 * Lo que importa:
 *  - cada barbero ofrece SU horario (o el de la barbería) menos SUS citas;
 *  - un bloqueo sin barbero ocupa a todos;
 *  - sin barbero pedido, cada instante sale una sola vez, a nombre del que
 *    tiene menos citas (empate: el primero de la lista);
 *  - la etiqueta dice con quién es.
 */

// Miércoles 5 de agosto de 2026, Ciudad de México (UTC-6).
const DIA = "2026-08-05";
const SETTINGS: CalendarSettings = {
  weeklyHours: { wed: [{ start: "10:00", end: "12:00" }] },
  slotMinutes: 60,
  bufferMinutes: 0,
  minNoticeHours: 0,
  maxDaysAhead: 7,
  timezone: "America/Mexico_City",
  connector: "enlace-fijo",
  meetingLink: null,
};
const NOW = new Date("2026-08-05T06:00:00.000Z"); // 00:00 en CDMX
const R = { fromISO: DIA, toISO: DIA, now: NOW };

const T10 = "2026-08-05T16:00:00.000Z"; // 10:00 CDMX
const T11 = "2026-08-05T17:00:00.000Z"; // 11:00 CDMX

const tono = { id: "brb_tono", name: "Toño", weeklyHours: null };
const memo = { id: "brb_memo", name: "Memo", weeklyHours: null };

function ocupado(startUtc: string, barberoId: string | null): BusyInterval {
  return {
    startUtc,
    endUtc: new Date(Date.parse(startUtc) + 60 * 60_000).toISOString(),
    barberoId,
  };
}

describe("libresPorBarbero", () => {
  it("un barbero: su horario, con la etiqueta de con quién", () => {
    const slots = libresPorBarbero(SETTINGS, [tono], [], R);
    expect(slots.map((s) => s.startUtc)).toEqual([T10, T11]);
    expect(slots.every((s) => s.agenda?.id === "brb_tono")).toBe(true);
    expect(slots[0]!.label).toMatch(/con Toño$/);
  });

  it("la cita de un barbero no ocupa al otro", () => {
    const busy = [ocupado(T10, "brb_tono")];
    expect(libresPorBarbero(SETTINGS, [tono], busy, R).map((s) => s.startUtc)).toEqual([T11]);
    expect(libresPorBarbero(SETTINGS, [memo], busy, R).map((s) => s.startUtc)).toEqual([
      T10,
      T11,
    ]);
  });

  it("un bloqueo de toda la barbería ocupa a todos", () => {
    const busy = [ocupado(T10, null)];
    const slots = libresPorBarbero(SETTINGS, [tono, memo], busy, R);
    expect(slots.map((s) => s.startUtc)).toEqual([T11]);
  });

  it("sin barbero pedido: cada hora una vez, con el que tiene menos citas", () => {
    // Toño ya tiene una cita a las 11; a las 10 están libres los dos y le
    // toca a Memo (menos carga). A las 11 solo queda Memo.
    const busy = [ocupado(T11, "brb_tono")];
    const slots = libresPorBarbero(SETTINGS, [tono, memo], busy, R);
    expect(slots.map((s) => [s.startUtc, s.agenda?.name])).toEqual([
      [T10, "Memo"],
      [T11, "Memo"],
    ]);
  });

  it("empate de carga: el primero de la lista", () => {
    const slots = libresPorBarbero(SETTINGS, [tono, memo], [], R);
    expect(slots.map((s) => s.agenda?.name)).toEqual(["Toño", "Toño"]);
  });

  it("un barbero con horario propio trabaja el suyo, no el de la barbería", () => {
    const tarde = {
      id: "brb_tarde",
      name: "Lalo",
      weeklyHours: { wed: [{ start: "11:00", end: "12:00" }] },
    };
    expect(settingsDeBarbero(SETTINGS, tarde).weeklyHours).toEqual(tarde.weeklyHours);
    expect(settingsDeBarbero(SETTINGS, tono)).toBe(SETTINGS);
    const slots = libresPorBarbero(SETTINGS, [tarde], [], R);
    expect(slots.map((s) => s.startUtc)).toEqual([T11]);
  });
});

describe("etiquetas y precios", () => {
  it("labelConBarbero solo agrega el nombre si hay barbero", () => {
    expect(labelConBarbero("mié 5 ago, 10:00", { id: "x", name: "Toño" })).toBe(
      "mié 5 ago, 10:00 con Toño"
    );
    expect(labelConBarbero("mié 5 ago, 10:00")).toBe("mié 5 ago, 10:00");
  });

  it("textoDeServicios lista los activos con precio y duración", () => {
    const base = { description: null, position: 0 };
    const servicios: Servicio[] = [
      { ...base, id: "s1", name: "Corte", priceCents: 25000, durationMinutes: 30, active: true },
      { ...base, id: "s2", name: "Barba", priceCents: 15050, durationMinutes: 20, active: true },
      { ...base, id: "s3", name: "Tinte", priceCents: 50000, durationMinutes: 90, active: false },
    ];
    const texto = textoDeServicios(servicios)!;
    expect(texto).toContain("- Corte: $250.00, 30 min");
    expect(texto).toContain("- Barba: $150.50, 20 min");
    expect(texto).not.toContain("Tinte");
  });

  it("sin servicios activos no hay bloque (el agente no afirma precios)", () => {
    expect(textoDeServicios([])).toBeNull();
  });
});

describe("resumenHorario", () => {
  const t = (start: string, end: string) => [{ start, end }];

  it("los días seguidos con el mismo horario van juntos", () => {
    const semana = Object.fromEntries(
      ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, t("12:00", "14:00")])
    );
    expect(resumenHorario(semana)).toBe("Lun–Dom 12:00–14:00");
    expect(
      resumenHorario({
        mon: t("10:00", "20:00"),
        tue: t("10:00", "20:00"),
        wed: t("10:00", "20:00"),
        sat: t("10:00", "15:00"),
      })
    ).toBe("Lun–Mié 10:00–20:00 · Sáb 10:00–15:00");
  });

  it("un día suelto va solo, y sin días abiertos lo dice", () => {
    expect(resumenHorario({ fri: t("09:00", "13:00") })).toBe("Vie 09:00–13:00");
    expect(resumenHorario({})).toBe("Sin días abiertos");
  });
});
