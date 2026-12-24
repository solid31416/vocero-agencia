// El migrador de drizzle-orm solo aplica lo que tiene fecha posterior a la
// última migración aplicada. Al unir una versión nueva de Vocero, una suya con
// fecha anterior a una propia se saltaría sin avisar en las bases que ya
// existen: el CRM arranca «sano» y falla al usar la columna que falta.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "drizzle");
const { entries } = JSON.parse(readFileSync(join(DIR, "meta/_journal.json"), "utf8")) as {
  entries: { idx: number; when: number; tag: string }[];
};

describe("migraciones", () => {
  it("van en orden de fecha y de número", () => {
    const desordenadas = entries.filter(
      (e, i) => e.idx !== i || !e.tag.startsWith(String(i).padStart(4, "0")) || (i > 0 && e.when <= entries[i - 1]!.when)
    );
    expect(desordenadas.map((e) => e.tag)).toEqual([]);
  });

  it("cada archivo .sql está en el índice, y al revés", () => {
    const archivos = readdirSync(DIR).filter((f) => f.endsWith(".sql")).map((f) => f.slice(0, -4));
    expect(archivos.sort()).toEqual(entries.map((e) => e.tag).sort());
  });
});
