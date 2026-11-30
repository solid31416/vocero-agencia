import { describe, expect, it } from "vitest";
import {
  cambioSchema,
  claveGiro,
  detectarMime,
  elegirEjemplo,
  GIRO_GENERAL,
  MAX_ENVIOS_POR_DIA,
  metaSchema,
  paraElAgente,
  problemaDelArchivo,
  type FormatoEjemplo,
} from "@/lib/biblioteca";

/** Módulo de la agencia — Biblioteca de ejemplos por giro: las reglas. */

const AHORA = new Date("2026-11-30T18:00:00Z");
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000);

const ej = (id: string, giro: string, formato: FormatoEjemplo = "imagen", activo = true) => ({
  id,
  titulo: `Título ${id}`,
  giro,
  formato,
  activo,
});

const TODOS = [
  ej("barba", "Barberías y estéticas"),
  ej("resta", "Restaurantes y cafeterías"),
  ej("resta_video", "Restaurantes y cafeterías", "video"),
  ej("gral", GIRO_GENERAL),
];

function elegir(
  giro: string,
  extra: { formato?: FormatoEjemplo; reenviar?: boolean } = {},
  previos: [string, number][] = [],
  archivos = TODOS
) {
  const r = elegirEjemplo(
    archivos,
    previos.map(([archivoId, horas]) => ({ archivoId, enviadoEn: hace(horas) })),
    { giro, formato: "imagen", reenviar: false, ...extra },
    AHORA
  );
  return r.ok ? `${r.archivo.id}${r.general ? " (general)" : ""}` : r.codigo;
}

describe("elegirEjemplo", () => {
  it("el del giro, sin importar acentos ni mayúsculas", () => {
    expect(elegir("Barberías y estéticas")).toBe("barba");
    expect(elegir("  BARBERIAS  y esteticas ")).toBe("barba");
    expect(claveGiro("Estéticas")).toBe("esteticas");
  });

  it("un giro sin ejemplo recibe el general, nunca el de otro giro", () => {
    expect(elegir("Gimnasios")).toBe("gral (general)");
    expect(elegir("Gimnasios", {}, [], [ej("barba", "Barberías")])).toBe("sin_ejemplo");
  });

  it("uno apagado no existe", () => {
    const apagado = [ej("barba", "Barberías", "imagen", false), ej("gral", GIRO_GENERAL)];
    expect(elegir("Barberías", {}, [], apagado)).toBe("gral (general)");
  });

  it("video y imagen no se sustituyen", () => {
    expect(elegir("Restaurantes y cafeterías", { formato: "video" })).toBe("resta_video");
    expect(elegir("Barberías y estéticas", { formato: "video" })).toBe("sin_ejemplo");
  });

  it("no se repite, ni días después, salvo que el cliente lo pida", () => {
    expect(elegir("Barberías y estéticas", {}, [["barba", 1]])).toBe("ya_enviado");
    expect(elegir("Barberías y estéticas", {}, [["barba", 100]])).toBe("ya_enviado");
    expect(elegir("Barberías y estéticas", { reenviar: true }, [["barba", 1]])).toBe("barba");
  });

  it("un solo reenvío al día", () => {
    const dos: [string, number][] = [["barba", 2], ["barba", 1]];
    expect(elegir("Barberías y estéticas", { reenviar: true }, dos)).toBe("ya_enviado");
    expect(
      elegir("Barberías y estéticas", { reenviar: true }, [["barba", 30], ["barba", 1]])
    ).toBe("barba");
  });

  it("reenviar sin haber mandado nada manda el primero", () => {
    expect(elegir("Barberías y estéticas", { reenviar: true })).toBe("barba");
  });

  it("con varios del giro, reenviar repite el último que salió", () => {
    const dos = [ej("b1", "Barberías"), ej("b2", "Barberías")];
    expect(elegir("Barberías", {}, [["b1", 2]], dos)).toBe("b2");
    expect(elegir("Barberías", { reenviar: true }, [["b1", 1], ["b2", 5]], dos)).toBe("b1");
  });

  it("no pasa del tope de 24 horas, tampoco con reenvíos", () => {
    const lleno = Array.from({ length: MAX_ENVIOS_POR_DIA }, (_, i): [string, number] => [`x${i}`, 2]);
    expect(elegir("Barberías y estéticas", {}, lleno)).toBe("limite");
    expect(
      elegir("Barberías y estéticas", { reenviar: true }, [["barba", 3], ...lleno.slice(1)])
    ).toBe("limite");
    expect(elegir("Barberías y estéticas", {}, lleno.map(([id]) => [id, 25]))).toBe("barba");
  });
});

describe("paraElAgente", () => {
  it("giros sin repetir, formatos que hay y títulos ya mandados; nunca ids", () => {
    const r = paraElAgente(
      [...TODOS, ej("otra", "barberias y esteticas"), ej("off", "Escuelas", "video", false)],
      [{ archivoId: "barba", enviadoEn: hace(1) }]
    );
    expect(r).toEqual({
      giros: ["Barberías y estéticas", "General", "Restaurantes y cafeterías"],
      formatos: ["imagen", "video"],
      enviados: ["Título barba"],
    });
  });

  it("sin ejemplos activos, no hay biblioteca", () => {
    expect(paraElAgente([], [])).toBeNull();
    expect(paraElAgente([ej("a", "X", "imagen", false)], [])).toBeNull();
  });
});

describe("los archivos", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
  const ftyp = (marca: string) =>
    bytes(0, 0, 0, 24, ...[..."ftyp", ...marca].map((c) => c.charCodeAt(0)));

  it("el tipo se lee de los bytes, no del nombre", () => {
    expect(detectarMime(bytes(0x89, 0x50, 0x4e, 0x47))).toBe("image/png");
    expect(detectarMime(bytes(0xff, 0xd8, 0xff))).toBe("image/jpeg");
    expect(detectarMime(ftyp("isom"))).toBe("video/mp4");
    expect(detectarMime(ftyp("qt  "))).toBe("video/quicktime");
    expect(detectarMime(new TextEncoder().encode("<html><script>"))).toBeNull();
    expect(detectarMime(new Uint8Array())).toBeNull();
  });

  it("los límites son los de WhatsApp", () => {
    const MB = 1024 * 1024;
    expect(problemaDelArchivo("image/png", 5 * MB)).toBeNull();
    expect(problemaDelArchivo("image/png", 5 * MB + 1)).toContain("5 MB");
    expect(problemaDelArchivo("video/mp4", 16 * MB)).toBeNull();
    expect(problemaDelArchivo("video/mp4", 16 * MB + 1)).toContain("16 MB");
    expect(problemaDelArchivo("video/quicktime", 10)).toContain("MP4");
    expect(problemaDelArchivo("application/pdf", 10)).not.toBeNull();
    expect(problemaDelArchivo("image/png", 0)).toContain("vacío");
  });

  it("título y giro son obligatorios y se limpian", () => {
    expect(metaSchema.parse({ titulo: " Cita ", giro: " Barberías   y  estéticas " })).toEqual({
      titulo: "Cita",
      giro: "Barberías y estéticas",
    });
    expect(metaSchema.safeParse({ titulo: "Cita", giro: "   " }).success).toBe(false);
    expect(cambioSchema.parse({ activo: false })).toEqual({ activo: false });
    expect(cambioSchema.safeParse({ giro: "" }).success).toBe(false);
  });
});
