import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  armarTexto,
  CONFIG_POR_DEFECTO,
  configSchema,
  esBaja,
  filasDeLista,
  idFilaResena,
  leerCalificacion,
  leerFilaResena,
  preguntadoHacePoco,
  textoAvisoBajo,
} from "@/lib/resenas";

/**
 * Barbería — «Califícanos»: después de «Asistió» se pregunta del 1 al 5, a
 * todos les llega el enlace de Google y al dueño se le avisa si es baja.
 */

const leer = (r: string) => readFileSync(path.resolve(__dirname, "../..", r), "utf8");
const ENLACE = "https://g.page/r/abc123/review";

describe("la calificación del cliente", () => {
  it("entiende un número solo, con estrellas o «de 5»", () => {
    expect(leerCalificacion("5")).toBe(5);
    expect(leerCalificacion(" 4 ")).toBe(4);
    expect(leerCalificacion("3 estrellas")).toBe(3);
    expect(leerCalificacion("1 estrella")).toBe(1);
    expect(leerCalificacion("4/5")).toBe(4);
    expect(leerCalificacion("2 de 5")).toBe(2);
    expect(leerCalificacion("5!")).toBe(5);
    expect(leerCalificacion("⭐⭐⭐⭐")).toBe(4);
    expect(leerCalificacion("⭐️⭐️⭐️⭐️⭐️")).toBe(5);
    // El título de la fila de la lista también se lee.
    expect(leerCalificacion("⭐⭐⭐ 3")).toBe(3);
  });

  it("una frase, otro número o nada no es calificación", () => {
    for (const t of ["", "hola", "0", "6", "10", "5 de la tarde?", "a las 5", "⭐⭐⭐⭐⭐⭐", "gracias 5", null, undefined]) {
      expect(leerCalificacion(t)).toBeNull();
    }
  });

  it("la lista va de 5 a 1 y cada fila dice de qué pregunta es", () => {
    const filas = filasDeLista("rsn_abc123");
    expect(filas.map((f) => leerFilaResena(f.id)?.calificacion)).toEqual([5, 4, 3, 2, 1]);
    expect(filas.every((f) => f.titulo.length <= 24)).toBe(true);
    expect(leerFilaResena(idFilaResena(2, "rsn_abc123"))).toEqual({ calificacion: 2, envioId: "rsn_abc123" });
    expect(leerFilaResena("agresena:6:rsn_abc")).toBeNull();
    expect(leerFilaResena("agcita:c:rec_abc")).toBeNull();
  });

  it("1 y 2 son bajas", () => {
    expect([1, 2, 3, 4, 5].map(esBaja)).toEqual([true, true, false, false, false]);
  });
});

describe("las reglas de Google y del envío", () => {
  it("las dos respuestas llevan el enlace: a todos les llega", () => {
    const v = { nombre: "Luis", enlace: ENLACE };
    expect(armarTexto(CONFIG_POR_DEFECTO.textoBueno, v)).toContain(ENLACE);
    expect(armarTexto(CONFIG_POR_DEFECTO.textoBajo, v)).toContain(ENLACE);
    const sinEnlace = configSchema.safeParse({ textoBajo: "Lo sentimos, {nombre}." });
    expect(sinEnlace.success).toBe(false);
  });

  it("no se enciende sin el enlace de Google, y el enlace es https", () => {
    expect(configSchema.safeParse({ activo: true }).success).toBe(false);
    expect(configSchema.safeParse({ activo: true, enlace: "http://g.page/r/x" }).success).toBe(false);
    expect(configSchema.safeParse({ activo: true, enlace: ENLACE }).success).toBe(true);
    expect(CONFIG_POR_DEFECTO.activo).toBe(false);
  });

  it("el teléfono del dueño se guarda solo con dígitos", () => {
    const r = configSchema.parse({ telefonoDueno: "81 1234-5678" });
    expect(r.telefonoDueno).toBe("8112345678");
    expect(configSchema.safeParse({ telefonoDueno: "123" }).success).toBe(false);
  });

  it("a un cliente se le pregunta máximo una vez cada N días", () => {
    const ahora = new Date("2026-12-10T17:00:00Z");
    const dias = (n: number) => new Date(ahora.getTime() - n * 86_400_000);
    expect(preguntadoHacePoco(null, ahora, 90)).toBe(false);
    expect(preguntadoHacePoco(dias(30), ahora, 90)).toBe(true);
    expect(preguntadoHacePoco(dias(91), ahora, 90)).toBe(false);
  });

  it("la pregunta usa el nombre y el barbero", () => {
    expect(armarTexto(CONFIG_POR_DEFECTO.textoPregunta, { nombre: "Luis", barbero: "Toño" })).toBe(
      "Hola Luis 💈 ¡Gracias por venir! ¿Cómo te fue con Toño? Califícanos del 1 al 5."
    );
    expect(armarTexto(CONFIG_POR_DEFECTO.textoPregunta, { nombre: "Luis" })).toBe(
      "Hola Luis 💈 ¡Gracias por venir! ¿Cómo te fue? Califícanos del 1 al 5."
    );
  });

  it("el aviso al dueño dice quién, cuánto y dónde escribirle", () => {
    const t = textoAvisoBajo({ contacto: "Luis", calificacion: 2, barbero: "Toño", enlace: "https://x/inbox" });
    expect(t).toContain("Luis calificó 2 de 5");
    expect(t).toContain("con Toño");
    expect(t).toContain("https://x/inbox");
  });
});

describe("dónde vive", () => {
  it("la calificación no despierta al agente y la atiende el CRM", () => {
    const ingest = leer("src/server/inbox/ingest.ts");
    expect(ingest).toMatch(/detectarCalificacion\(/);
    expect(ingest).toMatch(/\|\| calificacion \? \{ despertar: false \}/);
    expect(ingest).toMatch(/atenderCalificacion\(/);
  });

  it("solo cuenta citas realizadas, sin pruebas, y a las horas de envío", () => {
    const worker = leer("src/server/resenas/worker.ts");
    expect(worker).toMatch(/eq\(schema\.booking\.status, "realizada"\)/);
    expect(worker).toMatch(/eq\(schema\.booking\.isTest, false\)/);
    expect(worker).toMatch(/esHoraDeEscribir\(/);
    expect(leer("src/instrumentation.ts")).toMatch(/iniciarResenas\(\)/);
  });

  it("la tarjeta está en Avisos automáticos y la ruta pide administración", () => {
    expect(leer("src/app/(app)/settings/templates/page.tsx")).toMatch(/\{resenas && <ResenasCard \/>\}/);
    const ruta = leer("src/app/api/settings/resenas/route.ts");
    expect(ruta).toMatch(/if \(!canConfigure\(session\.role\)\)/);
    expect(ruta).toMatch(/if \(!resenasEnabled\(\)\) return new Response\(null, \{ status: 404 \}\)/);
  });
});
