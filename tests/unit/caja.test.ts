import { describe, expect, it } from "vitest";
import { CONFIG_POR_DEFECTO, cobroSchema, comision, configSchema, lunesDe, pesos, porcentajeDe, resumir } from "@/lib/caja";

const barberos = [
  { id: "bb_tono", name: "Toño" },
  { id: "bb_luis", name: "Luis" },
];
const cfg = configSchema.parse({ comisionPorDefecto: 50, comisiones: { bb_luis: 40 } });

describe("comisiones", () => {
  it("cada barbero con su porcentaje o el general; sin barbero, 0", () => {
    expect(porcentajeDe(cfg, "bb_tono")).toBe(50);
    expect(porcentajeDe(cfg, "bb_luis")).toBe(40);
    expect(porcentajeDe(cfg, null)).toBe(0);
  });
  it("redondea al centavo", () => {
    expect(comision(15_050, 33)).toBe(4967);
  });
});

describe("resumir", () => {
  const cobros = [
    { barberoId: "bb_tono", montoCents: 20_000, propinaCents: 3_000, metodo: "efectivo" as const },
    { barberoId: "bb_tono", montoCents: 15_000, propinaCents: 0, metodo: "tarjeta" as const },
    { barberoId: "bb_luis", montoCents: 25_000, propinaCents: 5_000, metodo: "transferencia" as const },
    { barberoId: null, montoCents: 12_000, propinaCents: 0, metodo: "efectivo" as const },
  ];

  it("ventas, propinas y lo que se le paga a cada uno", () => {
    const r = resumir(cobros, barberos, cfg);
    const tono = r.barberos.find((f) => f.nombre === "Toño")!;
    expect(tono).toMatchObject({ cobros: 2, ventasCents: 35_000, propinasCents: 3_000, pagarCents: 17_500 + 3_000 });
    const luis = r.barberos.find((f) => f.nombre === "Luis")!;
    expect(luis).toMatchObject({ pagarCents: 10_000 + 5_000, negocioCents: 15_000 });
    const sin = r.barberos.at(-1)!;
    expect(sin).toMatchObject({ barberoId: null, nombre: "Sin barbero", pagarCents: 0, negocioCents: 12_000 });
  });

  it("totales y por método (con propina)", () => {
    const r = resumir(cobros, barberos, cfg);
    expect(r.ventasCents).toBe(72_000);
    expect(r.propinasCents).toBe(8_000);
    expect(r.totalCents).toBe(80_000);
    expect(r.porMetodo).toEqual({ efectivo: 35_000, tarjeta: 15_000, transferencia: 30_000 });
    expect(r.pagarCents + r.negocioCents).toBe(r.totalCents);
  });

  it("propinas para el negocio si así se configura", () => {
    const r = resumir(cobros, barberos, { ...cfg, propinaAlBarbero: false });
    expect(r.barberos.find((f) => f.nombre === "Toño")!.pagarCents).toBe(17_500);
    expect(r.pagarCents + r.negocioCents).toBe(r.totalCents);
  });

  it("los barberos sin cobros salen en cero y sin «Sin barbero» si no hubo ventas sueltas", () => {
    const r = resumir([], barberos, CONFIG_POR_DEFECTO);
    expect(r.barberos.map((f) => f.nombre)).toEqual(["Toño", "Luis"]);
    expect(r.totalCents).toBe(0);
  });
});

describe("validación", () => {
  it("rechaza montos negativos o enormes y métodos raros", () => {
    const base = { montoCents: 20_000, metodo: "efectivo" };
    expect(cobroSchema.safeParse(base).success).toBe(true);
    expect(cobroSchema.safeParse({ ...base, montoCents: -1 }).success).toBe(false);
    expect(cobroSchema.safeParse({ ...base, montoCents: 10_000_001 }).success).toBe(false);
    expect(cobroSchema.safeParse({ ...base, metodo: "bitcoin" }).success).toBe(false);
    expect(configSchema.safeParse({ comisionPorDefecto: 101 }).success).toBe(false);
  });
});

describe("fechas y dinero", () => {
  it("el lunes de la semana", () => {
    expect(lunesDe("2026-11-28")).toBe("2026-11-23"); // sábado
    expect(lunesDe("2026-11-23")).toBe("2026-11-23"); // lunes
    expect(lunesDe("2026-11-29")).toBe("2026-11-23"); // domingo
  });
  it("pesos sin centavos cuando no hay", () => {
    expect(pesos(25_000)).toBe("$250");
    expect(pesos(25_050)).toBe("$250.50");
  });
});
