import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

const getDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", async () => ({ getDb, schema: await import("@/lib/db/schema") }));

import {
  borrarDatosDePrueba,
  esComandoReset,
  esContactoDePrueba,
  numerosDePrueba,
  reactivarSiEsReset,
  TABLAS_DE_MODULOS,
} from "@/server/reset-pruebas";

afterEach(() => {
  vi.unstubAllEnvs();
  getDb.mockReset();
});

const wa = (waIdentity: string) => ({ channel: "whatsapp", waIdentity });

describe("reset-pruebas: quién y con qué comando", () => {
  it("vacía o sin definir = ningún número", () => {
    expect(numerosDePrueba("").size).toBe(0);
    expect(numerosDePrueba(" , ,").size).toBe(0);
    vi.stubEnv("RESET_BORRA_NUMEROS", "");
    expect(numerosDePrueba().size).toBe(0);
  });

  it("521 y 52 son el mismo número, con o sin adornos", () => {
    const numeros = numerosDePrueba("+52 1 55 1234 5678");
    expect(esContactoDePrueba(wa("525512345678"), numeros)).toBe(true);
    expect(esContactoDePrueba(wa("5215512345678"), numeros)).toBe(true);
  });

  it("nunca por terminación, por identidad oculta ni en otro canal", () => {
    const numeros = numerosDePrueba("525512345678");
    expect(esContactoDePrueba(wa("528112345678"), numeros)).toBe(false);
    expect(esContactoDePrueba(wa("5512345678"), numeros)).toBe(false);
    expect(esContactoDePrueba(wa("bsuid:525512345678"), numeros)).toBe(false);
    expect(
      esContactoDePrueba({ channel: "instagram", waIdentity: "525512345678" }, numeros)
    ).toBe(false);
  });

  it("solo el comando exacto", () => {
    for (const si of ["/reset", "#reset", " /RESET \n"]) expect(esComandoReset(si)).toBe(true);
    for (const no of ["reset", "/reset ya", "quiero /reset", "", null, undefined]) {
      expect(esComandoReset(no)).toBe(false);
    }
  });

  it("un cliente cualquiera, u otro mensaje, no toca la base", async () => {
    vi.stubEnv("RESET_BORRA_NUMEROS", "525512345678");
    const base = { organizationId: "o", conversationId: "c" };
    expect(
      await reactivarSiEsReset({ ...base, contact: wa("528199999999"), text: "/reset" })
    ).toBe(false);
    expect(
      await reactivarSiEsReset({ ...base, contact: wa("525512345678"), text: "hola" })
    ).toBe(false);
    expect(getDb).not.toHaveBeenCalled();
  });

  it("con el módulo apagado ni siquiera consulta la base", async () => {
    vi.stubEnv("RESET_BORRA_NUMEROS", "");
    expect(await borrarDatosDePrueba("o", "c")).toBe(false);
    expect(getDb).not.toHaveBeenCalled();
  });
});

describe("reset-pruebas: que no se quede fuera una tabla nueva", () => {
  it("cada tabla del esquema con conversation_id o contact_id está decidida", () => {
    const borradas = [
      "message", "offered_slot", "ia_vuelta", "conversation_note",
      "conversion_event", "ad_attribution", "booking", "lead", "lead_stage_event",
      "message_reaction", "scheduled_followup",
    ];
    // Se quedan a propósito: el hilo mismo, el turno en curso, el chat fijado
    // (preferencia del equipo) y los casos del Laboratorio (nunca son reales).
    const seQuedan = ["conversation", "dispatch", "agent_test_case", "conversation_pin"];
    const ligadas = (Object.values(schema) as unknown[])
      .filter((t): t is PgTable => is(t, PgTable))
      .filter((t) =>
        Object.values(getTableColumns(t)).some((c) =>
          ["conversation_id", "contact_id"].includes(c.name)
        )
      )
      .map((t) => getTableName(t));
    expect(ligadas.filter((t) => ![...borradas, ...seQuedan].includes(t))).toEqual([]);
  });

  it("cada tabla de módulo con conversation_id está en la lista", () => {
    const archivos = (dir: string): string[] =>
      readdirSync(dir).flatMap((n) => {
        const ruta = path.join(dir, n);
        return statSync(ruta).isDirectory() ? archivos(ruta) : ruta.endsWith(".ts") ? [ruta] : [];
      });
    const halladas = new Set<string>();
    for (const ruta of archivos(path.resolve("src/server"))) {
      const texto = readFileSync(ruta, "utf8");
      for (const m of texto.matchAll(/CREATE TABLE IF NOT EXISTS (agencia_\w+) \(([\s\S]*?)\n\s*\)`/g)) {
        if (/\bconversation_id\b/.test(m[2]!)) halladas.add(m[1]!);
      }
    }
    // Se queda a propósito: es la cuenta de mensajes y su costo.
    halladas.delete("agencia_cobro_mensaje");
    expect([...halladas].sort()).toEqual([...TABLAS_DE_MODULOS].sort());
  });
});
