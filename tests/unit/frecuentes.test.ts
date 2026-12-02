import { describe, expect, it } from "vitest";
import { haceTexto, ordenar, perfilCliente, ritmoTexto, totales, type FrecuenteDto, type Visita } from "@/lib/frecuentes";

const AHORA = new Date("2026-11-28T18:00:00Z");
const hace = (dias: number) => new Date(AHORA.getTime() - dias * 86_400_000);
const v = (dias: number, extra: Partial<Visita> = {}): Visita => ({
  en: hace(dias),
  barbero: "Toño",
  servicio: "Corte",
  precioCents: 25000,
  ...extra,
});

describe("perfilCliente", () => {
  it("sin visitas no hay perfil", () => {
    expect(perfilCliente([], AHORA)).toBeNull();
  });

  it("una visita reciente: nuevo, sin ritmo, vuelve hacia las 4 semanas", () => {
    const p = perfilCliente([v(5)], AHORA)!;
    expect(p.estado).toBe("nuevo");
    expect(p.cadaDias).toBeNull();
    expect(p.visitas).toBe(1);
    expect(new Date(p.vuelveHacia).getTime()).toBe(hace(5).getTime() + 28 * 86_400_000);
  });

  it("viene cada 3 semanas y está en su tiempo: al día", () => {
    const p = perfilCliente([v(70), v(49), v(28), v(7)], AHORA)!;
    expect(p.cadaDias).toBe(21);
    expect(p.estado).toBe("al_dia");
    expect(p.frecuente).toBe(true);
    expect(p.gastoCents).toBe(100000);
  });

  it("pasó su ritmo (+3 días de gracia): ya le toca", () => {
    const p = perfilCliente([v(63), v(42), v(25)], AHORA)!;
    expect(p.cadaDias).toBe(19);
    expect(p.estado).toBe("le_toca");
  });

  it("más del doble de su ritmo: se está perdiendo", () => {
    const p = perfilCliente([v(100), v(80), v(60)], AHORA)!;
    expect(p.estado).toBe("perdido");
  });

  it("con cita por venir manda «agendado» aunque ya le tocara", () => {
    const p = perfilCliente([v(100), v(80), v(60)], AHORA, new Date(AHORA.getTime() + 86_400_000))!;
    expect(p.estado).toBe("agendado");
    expect(p.proximaCita).not.toBeNull();
  });

  it("una cita pasada no cuenta como próxima", () => {
    const p = perfilCliente([v(10)], AHORA, hace(1))!;
    expect(p.proximaCita).toBeNull();
    expect(p.estado).toBe("nuevo");
  });

  it("su tiempo decidido (lo que dijo o el general) manda sobre lo observado", () => {
    // Viene cada 3 semanas, pero dijo «cada 2»: a los 15 días ya le toca.
    const p = perfilCliente([v(57), v(36), v(15)], AHORA, null, undefined, 14)!;
    expect(p.cadaDias).toBe(21); // «Viene» sigue diciendo lo que se ve
    expect(p.estado).toBe("pronto");
    expect(perfilCliente([v(57), v(36), v(18)], AHORA, null, undefined, 14)!.estado).toBe("le_toca");
  });

  it("le toca pronto: su corte cae en los próximos 7 días (o hace muy poco)", () => {
    expect(perfilCliente([v(15)], AHORA, null, undefined, 21)!.estado).toBe("pronto"); // nuevo, pero ya casi le toca
    expect(perfilCliente([v(5)], AHORA, null, undefined, 21)!.estado).toBe("nuevo");
    expect(perfilCliente([v(50), v(29), v(15)], AHORA, null, undefined, 21)!.estado).toBe("pronto");
    expect(perfilCliente([v(50), v(29), v(13)], AHORA, null, undefined, 21)!.estado).toBe("al_dia");
    // Con cita apartada no le toca nada.
    expect(perfilCliente([v(50), v(29), v(15)], AHORA, new Date(AHORA.getTime() + 86_400_000), undefined, 21)!.estado).toBe("agendado");
  });

  it("dos servicios el mismo día no acortan el ritmo", () => {
    const p = perfilCliente([v(42), v(21), v(21, { servicio: "Barba" })], AHORA)!;
    expect(p.cadaDias).toBe(21);
    expect(p.visitas).toBe(3);
  });

  it("el gasto suma el precio de lista de las visitas con servicio", () => {
    const p = perfilCliente([v(30, { servicio: null, precioCents: null }), v(5, { precioCents: 30000 })], AHORA)!;
    expect(p.gastoCents).toBe(30000);
  });

  it("si ninguna visita tiene servicio, el gasto no se sabe (no es $0)", () => {
    const p = perfilCliente([v(30, { precioCents: null }), v(5, { precioCents: null })], AHORA)!;
    expect(p.gastoCents).toBeNull();
  });

  it("barbero y servicio favoritos: el más repetido (en empate, el reciente)", () => {
    const p = perfilCliente(
      [v(60, { barbero: "Memo" }), v(40, { barbero: "Memo" }), v(20, { barbero: "Toño", servicio: "Barba" }), v(5, { barbero: "Toño", servicio: "Barba" })],
      AHORA
    )!;
    expect(p.barberoFavorito).toBe("Toño");
    expect(p.servicioFavorito).toBe("Barba");
  });

  it("frecuente se mide con las visitas del último año si se pasan", () => {
    const visitas = [v(700), v(600), v(500), v(20)];
    expect(perfilCliente(visitas, AHORA, null, 1)!.frecuente).toBe(false);
    expect(perfilCliente(visitas, AHORA)!.frecuente).toBe(true);
  });
});

describe("textos", () => {
  it("haceTexto", () => {
    expect(haceTexto(0)).toBe("hoy");
    expect(haceTexto(1)).toBe("ayer");
    expect(haceTexto(5)).toBe("hace 5 días");
    expect(haceTexto(21)).toBe("hace 3 semanas");
    expect(haceTexto(90)).toBe("hace 3 meses");
  });
  it("ritmoTexto", () => {
    expect(ritmoTexto(null)).toBe("—");
    expect(ritmoTexto(10)).toBe("cada 10 días");
    expect(ritmoTexto(7 * 1 + 5)).toBe("cada 2 semanas");
    expect(ritmoTexto(21)).toBe("cada 3 semanas");
    expect(ritmoTexto(30)).toBe("cada 4 semanas");
    expect(ritmoTexto(60)).toBe("cada 2 meses");
  });
});

describe("ordenar y totales", () => {
  const c = (nombre: string, estado: FrecuenteDto["estado"], visitas: number, gastoCents: number, frecuente = false): FrecuenteDto => ({
    contactId: nombre,
    nombre,
    telefono: null,
    visitas,
    gastoCents,
    frecuente,
    estado,
    primeraVisita: AHORA.toISOString(),
    ultimaVisita: AHORA.toISOString(),
    diasDesdeUltima: 0,
    cadaDias: null,
    vuelveHacia: AHORA.toISOString(),
    barberoFavorito: null,
    servicioFavorito: null,
    proximaCita: null,
  });
  const lista = [c("a", "le_toca", 3, 50000), c("b", "le_toca", 6, 90000, true), c("c", "perdido", 2, 10000), c("d", "al_dia", 8, 200000, true)];

  it("«ya les toca» primero los que más dejan", () => {
    expect(ordenar(lista, "le_toca").map((x) => x.nombre)).toEqual(["b", "a"]);
  });
  it("«frecuentes» y «todos» por visitas", () => {
    expect(ordenar(lista, "frecuentes").map((x) => x.nombre)).toEqual(["d", "b"]);
    expect(ordenar(lista, "todos").map((x) => x.nombre)).toEqual(["d", "b", "a", "c"]);
  });
  it("totales por estado", () => {
    expect(totales(lista)).toEqual({ clientes: 4, frecuentes: 2, pronto: 0, leToca: 2, perdidos: 1, nuevos: 0 });
  });
});
