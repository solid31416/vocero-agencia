import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Barbería — «Eliminar cliente» en Clientes → Editar, solo para quien
 * administra. Se pidió para borrar los clientes de prueba capturados a mano.
 */

const leer = (r: string) => readFileSync(path.resolve(__dirname, "../..", r), "utf8");

describe("eliminar cliente", () => {
  it("la ruta exige rol de administración", () => {
    const ruta = leer("src/app/api/contacts/[id]/route.ts");
    expect(ruta).toMatch(/export const DELETE = withAuth/);
    expect(ruta).toMatch(/if \(!canConfigure\(session\.role\)\)[\s\S]*?403/);
  });

  it("no borra a quien tiene conversación ni una cita por venir", () => {
    const servidor = leer("src/server/contacts-eliminar.ts");
    expect(servidor).toMatch(/tiene_conversacion/);
    expect(servidor).toMatch(/cita_pendiente/);
    expect(servidor).toMatch(/gt\(schema\.booking\.scheduledAt, new Date\(\)\)/);
    // Todo pasa por el tenant.
    expect(servidor.match(/scoped\(/g)?.length).toBe(4);
  });

  it("el botón solo lo ve quien administra y pide confirmar", () => {
    const ui = leer("src/components/contacts/contacts-client.tsx");
    const bloque = ui.slice(ui.indexOf("<SoloAdministracion>"), ui.indexOf("</SoloAdministracion>"));
    expect(bloque).toMatch(/Eliminar cliente/);
    expect(bloque).toMatch(/Sí, eliminar/);
    expect(ui).toMatch(/method: "DELETE"/);
  });
});
