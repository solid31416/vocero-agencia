import { describe, expect, it } from "vitest";
import {
  decidirVuelta,
  finDePausa,
  HORAS_REACTIVACION_NUEVAS,
  horasParaVolverAtras,
  minutosDeReactivacion,
  MOTIVOS_QUE_VUELVEN,
  type EstadoPausa,
} from "@/server/inbox/reactivacion";
import { textoVuelta } from "@/lib/eventos-hilo";

/** 076 — Cuándo vuelve la IA sola y la pausa con duración. */

const H = 3_600_000;
const AHORA = new Date("2026-11-23T18:00:00.000Z");
const hace = (horas: number) => new Date(AHORA.getTime() - horas * H);

function estado(o: Partial<EstadoPausa> = {}): EstadoPausa {
  return {
    isTest: false,
    aiEnabled: true,
    handoffAt: null,
    handoffReason: null,
    aiPausedUntil: null,
    lastTeamOutAt: null,
    ...o,
  };
}

describe("decidirVuelta — traspaso a una persona", () => {
  it("vuelve cuando pasaron N desde la pausa", () => {
    const c = estado({ handoffAt: hace(30), handoffReason: "manual_reply", lastTeamOutAt: hace(25) });
    expect(decidirVuelta(c, { minutos: 24 * 60, now: AHORA })).toEqual({ motivo: "sin_equipo", horas: 24 });
  });

  it("contestar no alarga la pausa: cuenta desde el traspaso (barbería, 2026-12-03)", () => {
    // El equipo contestó hace 2 h en un traspaso de hace 3 días: igual vuelve.
    const c = estado({ handoffAt: hace(72), handoffReason: "manual_reply", lastTeamOutAt: hace(2) });
    expect(decidirVuelta(c, { minutos: 24 * 60, now: AHORA })).toEqual({ motivo: "sin_equipo", horas: 24 });
  });

  it("contestar apaga ai_enabled: con traspaso esa bandera no cuenta", () => {
    const c = estado({ aiEnabled: false, handoffAt: hace(30), handoffReason: "manual_reply", lastTeamOutAt: hace(30) });
    expect(decidirVuelta(c, { minutos: 24 * 60, now: AHORA })?.motivo).toBe("sin_equipo");
  });

  it("sin mensajes del equipo cuenta desde el traspaso", () => {
    const c = estado({ handoffAt: hace(23), handoffReason: "cliente" });
    expect(decidirVuelta(c, { minutos: 24 * 60, now: AHORA })).toBeNull();
    expect(decidirVuelta({ ...c, handoffAt: hace(24) }, { minutos: 24 * 60, now: AHORA })?.motivo).toBe("sin_equipo");
  });

  it("con el ajuste vacío (null) nunca vuelve", () => {
    const c = estado({ handoffAt: hace(500), handoffReason: "modelo" });
    expect(decidirVuelta(c, { minutos: null, now: AHORA })).toBeNull();
    expect(decidirVuelta(c, { minutos: 0 * 60, now: AHORA })).toBeNull();
  });

  it("nunca tras hostilidad ni con un motivo desconocido", () => {
    for (const motivo of ["hostilidad", "sin_credencial", "otro_que_no_existe"]) {
      const c = estado({ handoffAt: hace(500), handoffReason: motivo });
      expect(decidirVuelta(c, { minutos: 1 * 60, now: AHORA })).toBeNull();
    }
    expect(MOTIVOS_QUE_VUELVEN).not.toContain("hostilidad");
  });

  it("nunca en una conversación de prueba", () => {
    const c = estado({ isTest: true, handoffAt: hace(500), handoffReason: "cliente" });
    expect(decidirVuelta(c, { minutos: 1 * 60, now: AHORA })).toBeNull();
  });

  it("una IA que no está en pausa no «vuelve»", () => {
    expect(decidirVuelta(estado(), { minutos: 1 * 60, now: AHORA })).toBeNull();
  });
});

describe("decidirVuelta — pausa manual con fecha", () => {
  it("vuelve al vencer", () => {
    const c = estado({ aiEnabled: false, aiPausedUntil: hace(0.1) });
    expect(decidirVuelta(c, { minutos: null, now: AHORA })).toEqual({ motivo: "pausa_vencida", horas: null });
  });

  it("vigente, no vuelve aunque el traspaso ya cumpla las N horas", () => {
    const c = estado({ aiEnabled: false, aiPausedUntil: new Date(AHORA.getTime() + H), handoffAt: hace(100), handoffReason: "cliente" });
    expect(decidirVuelta(c, { minutos: 24 * 60, now: AHORA })).toBeNull();
  });

  it("sin fecha es indefinida", () => {
    const c = estado({ aiEnabled: false, aiPausedUntil: null });
    expect(decidirVuelta(c, { minutos: 1 * 60, now: AHORA })).toBeNull();
  });

  it("vencida, vuelve aunque el equipo haya escrito hace poco (barbería, 2026-12-03)", () => {
    const c = estado({ aiEnabled: false, aiPausedUntil: hace(1), lastTeamOutAt: hace(0.5) });
    expect(decidirVuelta(c, { minutos: 24 * 60, now: AHORA })?.motivo).toBe("pausa_vencida");
  });

  it("vencida con traspaso: manda la regla del equipo", () => {
    const c = estado({ aiEnabled: false, aiPausedUntil: hace(1), handoffAt: hace(2), handoffReason: "manual_reply", lastTeamOutAt: hace(2) });
    expect(decidirVuelta(c, { minutos: 24 * 60, now: AHORA })).toBeNull();
    expect(decidirVuelta(c, { minutos: null, now: AHORA })).toBeNull();
    expect(decidirVuelta(c, { minutos: 1 * 60, now: AHORA })).toEqual({ motivo: "sin_equipo", horas: 1 });
  });
});

describe("finDePausa", () => {
  it("1 hora", () => {
    expect(finDePausa("1h", "America/Mexico_City", AHORA)?.toISOString()).toBe("2026-11-23T19:00:00.000Z");
  });

  it("hasta mañana = las 9:00 del día siguiente en la zona del negocio", () => {
    // 18:00 UTC = 12:00 en CDMX (UTC−6): mañana 9:00 CDMX = 15:00 UTC.
    expect(finDePausa("manana", "America/Mexico_City", AHORA)?.toISOString()).toBe("2026-11-24T15:00:00.000Z");
    // En Madrid (UTC+1) ya son las 19:00: mañana 9:00 = 8:00 UTC.
    expect(finDePausa("manana", "Europe/Madrid", AHORA)?.toISOString()).toBe("2026-11-24T08:00:00.000Z");
    // A las 23:30 de CDMX sigue siendo la mañana siguiente.
    const noche = new Date("2026-11-24T05:30:00.000Z");
    expect(finDePausa("manana", "America/Mexico_City", noche)?.toISOString()).toBe("2026-11-24T15:00:00.000Z");
  });

  it("de madrugada, «hasta mañana» es la mañana de ese mismo día", () => {
    // 1:00 en CDMX del 24: vuelve a las 9:00 del 24, no del 25.
    const madrugada = new Date("2026-11-24T07:00:00.000Z");
    expect(finDePausa("manana", "America/Mexico_City", madrugada)?.toISOString()).toBe("2026-11-24T15:00:00.000Z");
    // 5:00 ya es de día: la del día siguiente.
    const temprano = new Date("2026-11-24T11:00:00.000Z");
    expect(finDePausa("manana", "America/Mexico_City", temprano)?.toISOString()).toBe("2026-11-25T15:00:00.000Z");
  });

  it("indefinida no tiene fin", () => {
    expect(finDePausa("indefinida", "America/Mexico_City", AHORA)).toBeNull();
  });
});

describe("valores por defecto y textos", () => {
  it("un negocio nuevo nace con 24 h", () => {
    expect(HORAS_REACTIVACION_NUEVAS).toBe(24);
  });

  it("el hilo dice por qué volvió", () => {
    expect(textoVuelta("sin_equipo", 24)).toBe("La IA volvió a atender (pasaron 24 h desde la pausa)");
    expect(textoVuelta("pausa_vencida", null)).toBe("La IA volvió a atender (terminó la pausa)");
    expect(textoVuelta("sin_equipo", null)).toBe("La IA volvió a atender (pasó el tiempo de la pausa)");
  });
});

/** Barbería (2026-12-03) — «que se reactive sola tras 5 minutos sin avisar al cliente». */
describe("la IA vuelve a los 5 minutos", () => {
  const MIN = 60_000;
  const haceMin = (m: number) => new Date(AHORA.getTime() - m * MIN);

  it("tras un traspaso, vuelve si el equipo lleva 5 minutos sin escribir", () => {
    const c = estado({ aiEnabled: false, handoffAt: haceMin(6), handoffReason: "manual_reply", lastTeamOutAt: haceMin(6) });
    expect(decidirVuelta(c, { minutos: 5, now: AHORA })).toEqual({ motivo: "sin_equipo", horas: null });
  });

  it("conteste o no el equipo: a los 5 minutos de la pausa vuelve", () => {
    const c = estado({ aiEnabled: false, handoffAt: haceMin(30), handoffReason: "manual_reply", lastTeamOutAt: haceMin(1) });
    expect(decidirVuelta(c, { minutos: 5, now: AHORA })?.motivo).toBe("sin_equipo");
  });

  it("antes de 5 minutos desde la pausa, sigue en pausa", () => {
    const c = estado({ aiEnabled: false, handoffAt: haceMin(4), handoffReason: "manual_reply", lastTeamOutAt: haceMin(4) });
    expect(decidirVuelta(c, { minutos: 5, now: AHORA })).toBeNull();
  });

  it("la hostilidad sigue sin volver", () => {
    const c = estado({ aiEnabled: false, handoffAt: haceMin(60), handoffReason: "hostil" });
    expect(decidirVuelta(c, { minutos: 5, now: AHORA })).toBeNull();
  });

  it("el botón pausa 5 minutos", () => {
    expect(finDePausa("5min", "America/Mexico_City", AHORA)?.toISOString()).toBe("2026-11-23T18:05:00.000Z");
    const c = estado({ aiEnabled: false, aiPausedUntil: haceMin(1) });
    expect(decidirVuelta(c, { minutos: 5, now: AHORA })?.motivo).toBe("pausa_vencida");
  });

  it("los minutos mandan; sin minutos, las horas de antes", () => {
    expect(minutosDeReactivacion({ minutos: 5, horas: 1 })).toBe(5);
    expect(minutosDeReactivacion({ minutos: null, horas: 24 })).toBe(1440);
    expect(minutosDeReactivacion({ minutos: null, horas: null })).toBeNull();
    expect(horasParaVolverAtras(5)).toBe(1);
    expect(horasParaVolverAtras(1440)).toBe(24);
    expect(horasParaVolverAtras(null)).toBeNull();
  });
});
