import { describe, expect, it } from "vitest";
import {
  appNavGroups,
  isNavActive,
  SETTINGS_ITEM,
  settingsSections,
} from "@/lib/nav";

/**
 * #87 — El menú agrupado y Ajustes en secciones. Lo que aparece y lo que no lo
 * deciden las banderas (`AGENDA`, `CHANNELS`, `ATRIBUCION`) y el rol; aquí se
 * afirma sobre el modelo, sin dibujar nada.
 *
 * Barbería: el menú lleva solo lo que se usa en una barbería (Bandeja, Citas,
 * Clientes y el Agente). El Pipeline y el Laboratorio siguen existiendo por
 * dentro, pero no están en el menú. Ajustes abre con la sección «Barbería»
 * (Barberos, Servicios y Horario) cuando la agenda está encendida.
 */

const labels = (groups: { items: { label: string }[] }[]) =>
  groups.map((g) => g.items.map((i) => i.label));

describe("barra lateral agrupada", () => {
  it("con todo apagado y como miembro: Trabajo y Resultados, sin Agente", () => {
    const groups = appNavGroups({ role: "member" });
    expect(groups.map((g) => g.title)).toEqual(["Trabajo", undefined]);
    expect(labels(groups)).toEqual([["Bandeja", "Clientes"], ["Resultados"]]);
  });

  it("AGENDA pone Citas después de la Bandeja", () => {
    const [trabajo] = appNavGroups({ agenda: true, role: "member" });
    expect(trabajo!.items.map((i) => i.label)).toEqual(["Bandeja", "Citas", "Clientes"]);
    expect(trabajo!.items[1]!.href).toBe("/bookings");
  });

  it("CAJA pone la Caja en Trabajo, después de Citas", () => {
    const [trabajo] = appNavGroups({ agenda: true, caja: true, role: "member" });
    expect(trabajo!.items.map((i) => i.label)).toEqual(["Bandeja", "Citas", "Caja", "Clientes"]);
    expect(trabajo!.items[2]!.href).toBe("/caja");
    const [sin] = appNavGroups({ agenda: true, role: "member" });
    expect(sin!.items.map((i) => i.href)).not.toContain("/caja");
  });

  it("ni el Pipeline ni el Laboratorio van en el menú de la barbería", () => {
    const hrefs = appNavGroups({ agenda: true, role: "owner" })
      .flatMap((g) => g.items)
      .map((i) => i.href);
    expect(hrefs).not.toContain("/pipeline");
    expect(hrefs).not.toContain("/lab");
  });

  it("la guía de inicio es de quien configura; el Agente, solo del power user", () => {
    for (const role of ["owner", "admin"]) {
      const grupo = appNavGroups({ role })[1]!;
      expect(grupo.items[0]).toMatchObject({ href: "/onboarding", label: "Guía de inicio" });
      expect(grupo.items.some((i) => i.href === "/agent")).toBe(role === "owner");
    }
    for (const role of ["member", null, undefined]) {
      const hrefs = appNavGroups({ role }).flatMap((g) => g.items.map((i) => i.href));
      expect(hrefs).not.toContain("/onboarding");
      expect(hrefs).not.toContain("/agent");
    }
  });

  it("solo la Bandeja lleva el contador y Ajustes queda fuera de los grupos", () => {
    const todos = appNavGroups({ agenda: true, role: "owner" }).flatMap((g) => g.items);
    expect(todos.filter((i) => i.badge).map((i) => i.href)).toEqual(["/inbox"]);
    expect(todos.map((i) => i.href)).not.toContain("/settings");
    expect(SETTINGS_ITEM.href).toBe("/settings");
    // Cada entrada trae su icono: el renglón lo pinta sin condicionar.
    for (const item of [...todos, SETTINGS_ITEM]) expect(item.icon).toBeDefined();
  });

  it("una ruta hija activa su entrada, y /settings no activa nada más", () => {
    expect(isNavActive("/inbox/cv_123", "/inbox")).toBe(true);
    expect(isNavActive("/inbox", "/inbox")).toBe(true);
    expect(isNavActive("/inboxes", "/inbox")).toBe(false);
    expect(isNavActive("/settings/ai", "/settings")).toBe(true);
    expect(isNavActive("/settings/ai", "/agent")).toBe(false);
  });
});

// Lo que ve cada rol está en power-user.test.ts; aquí, las banderas (power user).
describe("ajustes en secciones", () => {
  const role = "owner";
  const links = (s: { title: string; links: { label: string }[] }[]) =>
    Object.fromEntries(s.map((x) => [x.title, x.links.map((l) => l.label)]));

  const NEGOCIO = ["Marca", "Apariencia", "Plantillas", "Respuestas rápidas", "Equipo"];

  it("con todo apagado: Canales, Agente y Negocio con lo mínimo", () => {
    const sections = settingsSections({ role });
    expect(sections.map((s) => s.title)).toEqual(["Canales", "Agente", "Negocio"]);
    expect(links(sections)).toEqual({
      Canales: ["WhatsApp"],
      Agente: ["IA"],
      Negocio: NEGOCIO,
    });
  });

  it("AGENDA abre Ajustes con la sección Barbería", () => {
    const sections = settingsSections({ role, agenda: true });
    expect(sections.map((s) => s.title)).toEqual(["Barbería", "Canales", "Agente", "Negocio"]);
    expect(links(sections)).toEqual({
      Barbería: ["Barberos", "Servicios", "Horario", "Datos del local"],
      Canales: ["WhatsApp"],
      Agente: ["IA"],
      Negocio: NEGOCIO,
    });
  });

  it("cada bandera añade su enlace en su sección y en ninguna otra", () => {
    // 023: con un canal social, "Estado" abre la sección.
    expect(links(settingsSections({ role, messenger: true }))).toEqual({
      Canales: ["Estado", "WhatsApp", "Messenger"],
      Agente: ["IA"],
      Negocio: NEGOCIO,
    });
    expect(links(settingsSections({ role, instagram: true })).Canales).toEqual([
      "Estado",
      "WhatsApp",
      "Instagram",
    ]);
    expect(
      links(settingsSections({ role, instagram: true, messenger: true, tiktok: true })).Canales
    ).toEqual(["Estado", "WhatsApp", "Instagram", "Messenger", "TikTok"]);
    expect(links(settingsSections({ role, atribucion: true }))).toEqual({
      Canales: ["WhatsApp"],
      Agente: ["IA"],
      Negocio: [...NEGOCIO, "Anuncios"],
    });
  });

  it("con todo encendido, cada pantalla de Ajustes tiene exactamente un enlace", () => {
    const all = settingsSections({
      role,
      agenda: true,
      atribucion: true,
      instagram: true,
      messenger: true,
      tiktok: true,
    })
      .flatMap((s) => s.links)
      .map((l) => l.href);
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(
      [
        "/settings/barberos",
        "/settings/servicios",
        "/settings/calendar",
        "/settings/local",
        "/settings/channels",
        "/settings/whatsapp",
        "/settings/instagram",
        "/settings/messenger",
        "/settings/tiktok",
        "/settings/ai",
        "/settings/branding",
        "/settings/appearance",
        "/settings/templates",
        "/settings/quick-replies",
        "/settings/team",
        "/settings/ads",
      ].sort()
    );
  });

  it("el Laboratorio no está en Ajustes", () => {
    const hrefs = settingsSections({ role, agenda: true, atribucion: true, messenger: true })
      .flatMap((s) => s.links)
      .map((l) => l.href);
    expect(hrefs).not.toContain("/lab");
  });
});
