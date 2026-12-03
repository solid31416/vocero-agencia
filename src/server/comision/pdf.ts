import { ESTADO_CITA, nombreMes, pesos, type ReporteComision } from "@/lib/comision";
import { CARTA, DocumentoPdf, recortar } from "@/lib/pdf-simple";

/**
 * Barbería (2026-12-03) — el PDF de «Comisión por agendar»: resumen arriba
 * (citas × monto = total) y abajo la lista de cada cita que apartó Peter,
 * para que el dueño pueda revisarla una por una.
 */

const MARGEN = 40;
const ANCHO_UTIL = CARTA.ancho - MARGEN * 2;
const ACENTO: [number, number, number] = [0.05, 0.36, 1];
const GRIS: [number, number, number] = [0.42, 0.42, 0.47];
const FONDO: [number, number, number] = [0.95, 0.96, 0.98];

/** El espacio duro y el angosto que pone `Intl` (fuera de WinAnsi). */
const ESPACIOS_RAROS = new RegExp(`[${String.fromCharCode(0xa0, 0x202f)}]`, "g");

/** Fecha corta en la zona de la barbería, con espacios normales (WinAnsi). */
export function fechaCorta(iso: string, tz: string, conHora = true): string {
  const texto = new Intl.DateTimeFormat("es-MX", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    ...(conHora ? { hour: "numeric", minute: "2-digit" } : { year: "numeric" }),
  }).format(new Date(iso));
  return texto.replace(ESPACIOS_RAROS, " ");
}

const COLUMNAS: { titulo: string; ancho: number }[] = [
  { titulo: "#", ancho: 24 },
  { titulo: "Apartada", ancho: 86 },
  { titulo: "Cliente", ancho: 120 },
  { titulo: "Barbero", ancho: 78 },
  { titulo: "Servicio", ancho: 98 },
  { titulo: "Fecha de la cita", ancho: 80 },
  { titulo: "Estado", ancho: 46 },
];

export function pdfComision(r: ReporteComision): Uint8Array<ArrayBuffer> {
  const doc = new DocumentoPdf();
  let y = CARTA.alto - MARGEN;

  // ── Encabezado ──
  doc.rect(0, CARTA.alto - 6, CARTA.ancho, 6, ACENTO);
  y -= 14;
  doc.texto(MARGEN, y, "Comisión por agendar", { tam: 20, fuente: "negrita" });
  y -= 18;
  doc.texto(MARGEN, y, `${r.negocio || "Barbería"} · ${nombreMes(r.mes)}`, { tam: 11, color: GRIS });
  y -= 26;

  // ── Resumen ──
  const altoResumen = 74;
  doc.rect(MARGEN, y - altoResumen, ANCHO_UTIL, altoResumen, FONDO);
  const tercio = ANCHO_UTIL / 3;
  const cifras: [string, string][] = [
    ["Citas agendadas por Peter", String(r.citas.length)],
    ["Monto por cita", pesos(r.pesosPorCitaCents)],
    ["Total a pagar", pesos(r.totalCents)],
  ];
  cifras.forEach(([etiqueta, valor], i) => {
    const x = MARGEN + 16 + tercio * i;
    doc.texto(x, y - 24, etiqueta, { tam: 9, color: GRIS });
    doc.texto(x, y - 52, valor, { tam: 20, fuente: "negrita", color: i === 2 ? ACENTO : undefined });
  });
  y -= altoResumen + 18;

  const notas = [
    "Cuenta cada cita que Peter apartó por WhatsApp en el mes, por el día en que la apartó.",
    "Cuenta igual si el cliente asistió, no asistió o la cita sigue pendiente.",
    r.canceladas > 0
      ? `No cuentan las canceladas (${r.canceladas} este mes), ni las citas que agendó el equipo a mano.`
      : "No cuentan las canceladas ni las citas que agendó el equipo a mano.",
  ];
  for (const n of notas) {
    doc.texto(MARGEN, y, `• ${n}`, { tam: 9, color: GRIS });
    y -= 13;
  }
  y -= 12;

  // ── Tabla ──
  const altoFila = 17;
  const encabezado = () => {
    doc.rect(MARGEN, y - 5, ANCHO_UTIL, altoFila, [0.9, 0.92, 0.97]);
    let x = MARGEN + 4;
    for (const c of COLUMNAS) {
      doc.texto(x, y, c.titulo, { tam: 8.5, fuente: "negrita" });
      x += c.ancho;
    }
    y -= altoFila;
  };

  if (r.citas.length === 0) {
    doc.texto(MARGEN, y, "Peter no apartó citas en este mes.", { tam: 11, color: GRIS });
  } else {
    encabezado();
    r.citas.forEach((c, i) => {
      if (y < MARGEN + 30) {
        doc.nuevaPagina();
        y = CARTA.alto - MARGEN - 10;
        encabezado();
      }
      const celdas = [
        String(i + 1),
        fechaCorta(c.apartadaEn, r.timezone),
        c.cliente,
        c.barbero ?? "—",
        c.servicio ?? "—",
        fechaCorta(c.citaEn, r.timezone),
        ESTADO_CITA[c.estado],
      ];
      let x = MARGEN + 4;
      celdas.forEach((t, k) => {
        const ancho = COLUMNAS[k]?.ancho ?? 60;
        doc.texto(x, y, recortar(t, ancho - 6, 8.5), { tam: 8.5 });
        x += ancho;
      });
      doc.linea(MARGEN, y - 5, MARGEN + ANCHO_UTIL, y - 5);
      y -= altoFila;
    });
    y -= 6;
    if (y < MARGEN + 30) {
      doc.nuevaPagina();
      y = CARTA.alto - MARGEN - 10;
    }
    doc.texto(
      MARGEN + ANCHO_UTIL,
      y,
      `${r.citas.length} ${r.citas.length === 1 ? "cita" : "citas"} × ${pesos(r.pesosPorCitaCents)} = ${pesos(r.totalCents)}`,
      { tam: 11, fuente: "negrita", alinear: "der" }
    );
  }

  // ── Pie en cada página ──
  const total = doc.totalPaginas;
  const generado = `Generado el ${fechaCorta(r.generadoEn, r.timezone)} (hora de la barbería)`;
  for (let p = 1; p <= total; p++) {
    doc.irAPagina(p);
    doc.texto(MARGEN, 22, generado, { tam: 8, color: GRIS });
    doc.texto(CARTA.ancho - MARGEN, 22, `Página ${p} de ${total}`, { tam: 8, color: GRIS, alinear: "der" });
  }

  return doc.generar(`Comisión por agendar ${r.mes}`);
}
