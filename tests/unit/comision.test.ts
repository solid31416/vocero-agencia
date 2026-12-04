import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  aCentavos,
  comisionSchema,
  mesSchema,
  moverMes,
  nombreMes,
  puedeVerComision,
  totalComision,
  type ReporteComision,
} from "@/lib/comision";
import { cadenaPdf, medirTexto, recortar } from "@/lib/pdf-simple";
import { fechaCorta, pdfComision } from "@/server/comision/pdf";

/**
 * Barbería (2026-12-03) — «Comisión por agendar»: un monto fijo por cada cita
 * que aparta Peter, asista o no el cliente. El power user la ve siempre y
 * cambia el monto y si el dueño la ve; el dueño (admin) la ve y baja el PDF
 * solo si se la encendieron (2026-12-04, apagado por defecto).
 */

const leer = (r: string) => readFileSync(path.resolve(__dirname, "../..", r), "utf8");
const latin1 = (b: Uint8Array) => Array.from(b, (x) => String.fromCharCode(x)).join("");

function reporte(n: number, extra: Partial<ReporteComision> = {}): ReporteComision {
  return {
    mes: "2026-11",
    timezone: "America/Mexico_City",
    pesosPorCitaCents: 2500,
    visibleAdmin: false,
    citas: Array.from({ length: n }, (_, i) => ({
      id: `bk_${i}`,
      apartadaEn: "2026-11-03T18:00:00.000Z",
      citaEn: "2026-11-05T23:00:00.000Z",
      cliente: i === 0 ? "José (Pepe) Núñez \ «VIP»" : `Cliente ${i}`,
      barbero: i % 2 ? "Luis" : null,
      servicio: "Corte y barba",
      estado: (["agendada", "realizada", "no_show"] as const)[i % 3]!,
    })),
    canceladas: 2,
    totalCents: n * 2500,
    negocio: "PepeBarber",
    generadoEn: "2026-12-03T20:00:00.000Z",
    ...extra,
  };
}

describe("el cálculo", () => {
  it("es citas × monto, en centavos", () => {
    expect(totalComision(12, 2500)).toBe(30000);
    expect(totalComision(0, 2500)).toBe(0);
    expect(aCentavos(25.5)).toBe(2550);
    expect(aCentavos(0.1 + 0.2)).toBe(30);
  });

  it("el monto no puede ser negativo ni absurdo", () => {
    expect(comisionSchema.safeParse({ pesosPorCita: 25 }).success).toBe(true);
    expect(comisionSchema.safeParse({ pesosPorCita: 0 }).success).toBe(true);
    expect(comisionSchema.safeParse({ pesosPorCita: -1 }).success).toBe(false);
    expect(comisionSchema.safeParse({ pesosPorCita: 1_000_000 }).success).toBe(false);
  });

  it("se puede cambiar solo la visibilidad, pero no mandar nada", () => {
    expect(comisionSchema.safeParse({ visibleAdmin: true }).success).toBe(true);
    expect(comisionSchema.safeParse({ visibleAdmin: "si" }).success).toBe(false);
    expect(comisionSchema.safeParse({}).success).toBe(false);
  });

  it("los meses", () => {
    expect(mesSchema.safeParse("2026-11").success).toBe(true);
    expect(mesSchema.safeParse("2026-13").success).toBe(false);
    expect(mesSchema.safeParse("nov").success).toBe(false);
    expect(moverMes("2026-12", 1)).toBe("2027-01");
    expect(moverMes("2026-01", -1)).toBe("2025-12");
    expect(nombreMes("2026-11")).toBe("noviembre de 2026");
  });
});

describe("qué cuenta (independiente de si asistió)", () => {
  const src = leer("src/server/comision/reporte.ts");
  it("solo citas de Peter, sin bloqueos ni pruebas, por el día en que se apartaron", () => {
    expect(src).toContain('eq(b.source, "ai")');
    expect(src).toContain('eq(b.kind, "session")');
    expect(src).toContain("eq(b.isTest, false)");
    expect(src).toContain("gte(b.createdAt, inicio)");
    expect(src).toContain("lt(b.createdAt, fin)");
  });
  it("las canceladas no cuentan; asistió / no asistió / agendada sí", () => {
    expect(src).toContain('f.status === "cancelada"');
    expect(src).not.toMatch(/realizada|no_show/);
  });
});

describe("permisos", () => {
  it("el power user siempre; el dueño solo si se la encendieron; el equipo nunca", () => {
    expect(puedeVerComision("owner", false)).toBe(true);
    expect(puedeVerComision("owner", true)).toBe(true);
    expect(puedeVerComision("admin", false)).toBe(false);
    expect(puedeVerComision("admin", true)).toBe(true);
    expect(puedeVerComision("member", true)).toBe(false);
    expect(puedeVerComision(null, true)).toBe(false);
  });

  it("cambiar (monto y visibilidad): solo power user", () => {
    const api = leer("src/app/api/comision/route.ts");
    expect(api).toContain("export const PUT = withPowerUser(");
    expect(api).toContain("puedeEditar: esPowerUser(session.role)");
  });

  it("la pantalla, el botón de Resultados, la API y el PDF revisan la visibilidad", () => {
    for (const r of [
      "src/app/api/comision/route.ts",
      "src/app/api/comision/pdf/route.ts",
      "src/app/(app)/results/comision/page.tsx",
      "src/app/(app)/results/page.tsx",
    ]) {
      expect(leer(r), r).toContain("puedeVerComision(session.role, await leerVisibleAdmin(session.organizationId))");
    }
  });

  it("apagada por defecto", () => {
    const store = leer("src/server/comision/store.ts");
    expect(store).toContain("visible_admin boolean NOT NULL DEFAULT false");
    expect(store).toContain("{ pesosPorCitaCents: 0, visibleAdmin: false }");
  });
});

describe("el PDF", () => {
  it("escapa paréntesis y diagonales, y pasa acentos a WinAnsi", () => {
    expect(cadenaPdf("a(b)c\\")).toBe("(a\(b\)c\\)");
    expect(cadenaPdf("Núñez")).toBe("(N\372\361ez)");
    expect(cadenaPdf("💈")).toBe("(?)");
  });

  it("mide y recorta", () => {
    expect(medirTexto("abc", 10)).toBeGreaterThan(0);
    const r = recortar("Un nombre larguísimo de cliente que no cabe", 60, 9);
    expect(r.endsWith("...")).toBe(true);
    expect(medirTexto(r, 9)).toBeLessThanOrEqual(60);
  });

  it("es un PDF válido, con el total y el xref bien contado", () => {
    const bytes = pdfComision(reporte(3));
    const s = latin1(bytes);
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(s).toContain("/Count 1");
    expect(s).toContain("$75.00");
    // cada entrada del xref apunta al inicio de su objeto
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
    const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    offsets.forEach((o, i) => expect(s.slice(o).startsWith(`${i + 1} 0 obj`)).toBe(true));
  });

  it("muchas citas se van a varias páginas", () => {
    const s = latin1(pdfComision(reporte(90)));
    const paginas = Number(/\/Count (\d+)/.exec(s)![1]);
    expect(paginas).toBeGreaterThan(1);
    expect(s).toContain(`(P\341gina ${paginas} de ${paginas})`);
  });

  it("sin citas también sale", () => {
    const s = latin1(pdfComision(reporte(0, { totalCents: 0 })));
    expect(s).toContain("Peter no apart\363 citas en este mes.");
  });

  it("las fechas no llevan espacios fuera de WinAnsi", () => {
    expect(fechaCorta("2026-11-05T23:00:00.000Z", "America/Mexico_City")).not.toMatch(/[^\x20-\xff]/);
  });
});
