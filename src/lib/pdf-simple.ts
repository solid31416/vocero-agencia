/**
 * Barbería (2026-12-03) — un escritor de PDF mínimo, sin dependencias.
 *
 * Lo justo para un reporte de texto y tablas: tamaño carta, Helvetica y
 * Helvetica-Bold (las 14 fuentes estándar, no se incrusta nada), texto en
 * WinAnsi (acentos, ñ, « » y $ sí; emojis no: se cambian por «?»),
 * rectángulos de color y líneas. Varias páginas.
 */

export const CARTA = { ancho: 612, alto: 792 } as const;

type Fuente = "normal" | "negrita";
type Color = [number, number, number];

/** Anchos de Helvetica (1/1000 de em) para medir texto; lo demás usa 556. */
const ANCHOS_HELV: Record<string, number> = {
  " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333,
  "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584,
  ">": 584, "?": 556, "@": 1015, A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722,
  I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611,
  U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, "[": 278, "]": 278, _: 556, a: 556, b: 556,
  c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556,
  o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  "«": 556, "»": 556, "·": 278, "×": 584, "—": 1000, "–": 556,
};
const MAS_ANCHO_NEGRITA = 1.06;

function anchoLetra(ch: string): number {
  const base = ch.normalize("NFD")[0] ?? ch;
  return ANCHOS_HELV[ch] ?? ANCHOS_HELV[base] ?? 556;
}

/** Ancho del texto, en puntos. */
export function medirTexto(texto: string, tam: number, fuente: Fuente = "normal"): number {
  let s = 0;
  for (const ch of texto) s += anchoLetra(ch);
  return (s / 1000) * tam * (fuente === "negrita" ? MAS_ANCHO_NEGRITA : 1);
}

/** Recorta con «…» para que quepa en `max` puntos. */
export function recortar(texto: string, max: number, tam: number, fuente: Fuente = "normal"): string {
  if (medirTexto(texto, tam, fuente) <= max) return texto;
  let t = texto;
  while (t.length > 1 && medirTexto(`${t}...`, tam, fuente) > max) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

// Los caracteres de WinAnsi fuera de Latin-1 (0x80–0x9F).
const WIN_ANSI_EXTRA: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "•": 0x95, "–": 0x96, "—": 0x97,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "™": 0x99,
};

/** El texto como cadena literal de PDF en WinAnsi, con `( ) \` escapados. */
export function cadenaPdf(texto: string): string {
  let out = "(";
  for (const ch of texto) {
    let code = WIN_ANSI_EXTRA[ch] ?? ch.codePointAt(0) ?? 63;
    if (code > 255 || (code < 32 && code !== 9)) code = 63; // «?»
    if (ch === "(" || ch === ")" || ch === "\\") out += `\\${ch}`;
    else if (code >= 32 && code < 127) out += String.fromCharCode(code);
    else out += `\\${code.toString(8).padStart(3, "0")}`;
  }
  return `${out})`;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const rgb = (c: Color) => c.map((x) => num(x)).join(" ");

export class DocumentoPdf {
  private paginas: string[][] = [];
  private actual: string[] = [];

  constructor() {
    this.paginas.push(this.actual);
  }

  nuevaPagina(): void {
    this.actual = [];
    this.paginas.push(this.actual);
  }

  get totalPaginas(): number {
    return this.paginas.length;
  }

  /** Vuelve a escribir sobre una página ya hecha (1 = la primera), p. ej. para el pie «1 de 3». */
  irAPagina(n: number): void {
    const p = this.paginas[n - 1];
    if (p) this.actual = p;
  }

  /** Texto con la línea base en (x, y); y cuenta desde ABAJO, como en PDF. */
  texto(
    x: number,
    y: number,
    texto: string,
    opts: { tam?: number; fuente?: Fuente; color?: Color; alinear?: "izq" | "der" | "centro" } = {}
  ): void {
    const tam = opts.tam ?? 10;
    const fuente = opts.fuente ?? "normal";
    let xx = x;
    if (opts.alinear === "der") xx = x - medirTexto(texto, tam, fuente);
    if (opts.alinear === "centro") xx = x - medirTexto(texto, tam, fuente) / 2;
    const f = fuente === "negrita" ? "F2" : "F1";
    this.actual.push(
      `BT ${rgb(opts.color ?? [0.1, 0.1, 0.12])} rg /${f} ${num(tam)} Tf ${num(xx)} ${num(y)} Td ${cadenaPdf(texto)} Tj ET`
    );
  }

  rect(x: number, y: number, ancho: number, alto: number, relleno: Color): void {
    this.actual.push(`${rgb(relleno)} rg ${num(x)} ${num(y)} ${num(ancho)} ${num(alto)} re f`);
  }

  linea(x1: number, y1: number, x2: number, y2: number, color: Color = [0.82, 0.82, 0.85], grosor = 0.6): void {
    this.actual.push(`${rgb(color)} RG ${num(grosor)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`);
  }

  /** Los bytes del PDF. */
  generar(titulo = ""): Uint8Array<ArrayBuffer> {
    const objetos: string[] = [];
    // 1 catálogo · 2 páginas · 3 Helvetica · 4 Helvetica-Bold · 5 info · luego (contenido, página) por página
    const n = this.paginas.length;
    const idsPagina = Array.from({ length: n }, (_, i) => 7 + i * 2);
    objetos[1] = "<< /Type /Catalog /Pages 2 0 R >>";
    objetos[2] = `<< /Type /Pages /Kids [${idsPagina.map((id) => `${id} 0 R`).join(" ")}] /Count ${n} >>`;
    objetos[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
    objetos[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
    objetos[5] = `<< /Title ${cadenaPdf(titulo)} /Producer (CRM) >>`;
    this.paginas.forEach((ops, i) => {
      const contenido = ops.join("\n");
      const idCont = 6 + i * 2;
      objetos[idCont] = `<< /Length ${bytesLatin1(contenido).length} >>\nstream\n${contenido}\nendstream`;
      objetos[idCont + 1] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${CARTA.ancho} ${CARTA.alto}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${idCont} 0 R >>`;
    });

    let salida = "%PDF-1.4\n%âãÏÓ\n";
    const offsets: number[] = [];
    for (let id = 1; id < objetos.length; id++) {
      offsets[id] = bytesLatin1(salida).length;
      salida += `${id} 0 obj\n${objetos[id]}\nendobj\n`;
    }
    const xref = bytesLatin1(salida).length;
    salida += `xref\n0 ${objetos.length}\n0000000000 65535 f \n`;
    for (let id = 1; id < objetos.length; id++) {
      salida += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
    }
    salida += `trailer\n<< /Size ${objetos.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return bytesLatin1(salida);
  }
}

/** Todo lo que escribimos ya es ASCII o Latin-1 (un byte por carácter). */
function bytesLatin1(s: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}
