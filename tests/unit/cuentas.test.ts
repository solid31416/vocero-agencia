import { verifyPassword } from "better-auth/crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería — administrar cuentas que ya existen. La base es de mentira: anota
 * qué se le pide y en qué orden. Que el borrado arrastre (o conserve) lo demás
 * lo hacen las llaves foráneas y eso no se prueba aquí.
 */

type Cuenta = { userId: string; role: string };
const st = vi.hoisted(() => ({
  session: { userId: "usr_yo", organizationId: "org_1", role: "owner" },
  cuenta: null as { userId: string; role: string } | null,
  conContrasena: true,
  falla: false,
  pasos: [] as { que: string; tabla?: unknown; valores?: Record<string, unknown>; where?: unknown }[],
  lista: [] as Record<string, unknown>[],
}));

vi.hoisted(() => {
  Object.assign(process.env, {
    APP_BASE_URL: "http://localhost:3000",
    DATABASE_URL: "postgres://prueba:prueba@localhost:5432/prueba",
    BETTER_AUTH_SECRET: "x".repeat(40),
    ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
    META_WEBHOOK_VERIFY_TOKEN: "y".repeat(40),
  });
});

vi.mock("@/lib/auth/session", () => {
  const actual = async () => st.session;
  return { requireSession: actual, getSessionOrNull: actual, UnauthorizedError: class extends Error {} };
});

vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  const tx = {
    select: () => ({
      from: () => ({
        where: (where: unknown) => ({
          for: (modo: string) => ({
            limit: async () => {
              st.pasos.push({ que: `select ${modo}`, where });
              return st.cuenta ? [st.cuenta] : [];
            },
          }),
        }),
      }),
    }),
    update: (tabla: unknown) => ({
      set: (valores: Record<string, unknown>) => ({
        where: (where: unknown) => {
          st.pasos.push({ que: "update", tabla, valores, where });
          return Object.assign(Promise.resolve(), {
            returning: async () => (st.conContrasena ? [{ id: "acc_1" }] : []),
          });
        },
      }),
    }),
    delete: (tabla: unknown) => ({
      where: async (where: unknown) => {
        if (st.falla) throw new Error("se cayó la base");
        st.pasos.push({ que: "delete", tabla, where });
      },
    }),
  };
  const db = {
    transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
      const r = await fn(tx);
      st.pasos.push({ que: "commit" });
      return r;
    },
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async (where: unknown) => {
            st.pasos.push({ que: "lista", where });
            return st.lista;
          },
        }),
      }),
    }),
  };
  return { ...real, getDb: () => db };
});

import { GET as abrirEventos } from "@/app/api/events/route";
import { DELETE, PATCH } from "@/app/api/settings/team/[id]/route";
import { PUT } from "@/app/api/settings/team/[id]/password/route";
import { GET as listar } from "@/app/api/settings/team/route";
import { CuentaAcciones } from "@/components/settings/cuenta-acciones";
import { contrasenaTemporal } from "@/lib/contrasena-temporal";
import { schema } from "@/lib/db";
import { publish } from "@/server/events/bus";
import { registrarConexion } from "@/server/events/conexiones";

const ctx = { params: Promise.resolve({ id: "mem_otra" }) };
const req = (method: string, cuerpo?: unknown) =>
  new Request("http://localhost/api/x", {
    method,
    ...(cuerpo ? { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) } : {}),
  });

const acciones = {
  tipo: (role = "member") => PATCH(req("PATCH", { role }), ctx),
  contrasena: (password = "nueva-contrasena") => PUT(req("PUT", { password }), ctx),
  borrar: () => DELETE(req("DELETE"), ctx),
};
const params = (where: unknown) => new PgDialect().sqlToQuery(where as SQL).params;
const cambios = () => st.pasos.filter((p) => p.que === "update" || p.que === "delete");

beforeEach(() => {
  st.session = { userId: "usr_yo", organizationId: "org_1", role: "owner" };
  st.cuenta = { userId: "usr_otra", role: "member" };
  st.conContrasena = true;
  st.falla = false;
  st.pasos = [];
  st.lista = [];
});

describe("quién administra qué cuenta", () => {
  const casos: [string, Cuenta, { tipo: number; contrasena: number; borrar: number }][] = [
    ["owner", { userId: "usr_otra", role: "admin" }, { tipo: 200, contrasena: 200, borrar: 200 }],
    ["owner", { userId: "usr_otra", role: "member" }, { tipo: 200, contrasena: 200, borrar: 200 }],
    ["owner", { userId: "usr_yo", role: "owner" }, { tipo: 403, contrasena: 403, borrar: 403 }],
    ["owner", { userId: "usr_otra", role: "owner" }, { tipo: 403, contrasena: 403, borrar: 403 }],
    ["admin", { userId: "usr_otra", role: "member" }, { tipo: 200, contrasena: 200, borrar: 200 }],
    ["admin", { userId: "usr_otra", role: "admin" }, { tipo: 403, contrasena: 403, borrar: 403 }],
    ["admin", { userId: "usr_yo", role: "admin" }, { tipo: 403, contrasena: 403, borrar: 403 }],
    ["admin", { userId: "usr_otra", role: "owner" }, { tipo: 403, contrasena: 403, borrar: 403 }],
    ["member", { userId: "usr_otra", role: "member" }, { tipo: 403, contrasena: 403, borrar: 403 }],
    ["member", { userId: "usr_yo", role: "member" }, { tipo: 403, contrasena: 403, borrar: 403 }],
  ];

  it.each(casos)("%s sobre %o", async (role, cuenta, esperado) => {
    st.session = { ...st.session, role };
    st.cuenta = cuenta;
    for (const [accion, status] of Object.entries(esperado)) {
      st.pasos = [];
      const res = await acciones[accion as keyof typeof acciones]();
      expect(res.status, accion).toBe(status);
      if (status !== 200) expect(cambios(), accion).toEqual([]);
    }
  });

  it("el administrador no convierte a nadie en administrador, y nadie en power user", async () => {
    st.session = { ...st.session, role: "admin" };
    expect((await acciones.tipo("admin")).status).toBe(403);
    expect((await acciones.tipo("owner")).status).toBe(422);
    st.session = { ...st.session, role: "owner" };
    expect((await acciones.tipo("owner")).status).toBe(422);
    expect(cambios()).toEqual([]);
  });

  it("una cuenta que no está en este negocio da 404 y no cambia nada", async () => {
    st.cuenta = null;
    for (const accion of Object.values(acciones)) expect((await accion()).status).toBe(404);
    expect(cambios()).toEqual([]);
  });

  it("busca la cuenta solo en el negocio de la sesión y la bloquea", async () => {
    await acciones.tipo("admin");
    expect(st.pasos[0]!.que).toBe("select update");
    expect(params(st.pasos[0]!.where)).toEqual(["org_1", "mem_otra"]);
    const [cambio] = cambios();
    expect(cambio).toMatchObject({ que: "update", valores: { role: "admin" } });
    expect(cambio!.tabla).toBe(schema.member);
    expect(params(cambio!.where)).toEqual(["org_1", "mem_otra"]);
  });
});

describe("restablecer la contraseña", () => {
  it("guarda una que el inicio de sesión acepta y cierra las sesiones de esa cuenta", async () => {
    expect((await acciones.contrasena("otra-contrasena")).status).toBe(200);
    const [clave, sesiones] = cambios();
    expect(clave!.tabla).toBe(schema.account);
    expect(params(clave!.where)).toEqual(["usr_otra", "credential"]);
    const hash = clave!.valores!.password as string;
    expect(hash).not.toContain("otra-contrasena");
    expect(await verifyPassword({ hash, password: "otra-contrasena" })).toBe(true);
    expect(sesiones).toMatchObject({ que: "delete" });
    expect(sesiones!.tabla).toBe(schema.session);
    expect(params(sesiones!.where)).toEqual(["usr_otra"]);
  });

  it("rechaza una corta, y no cierra sesiones si la cuenta no usa contraseña", async () => {
    expect((await acciones.contrasena("corta")).status).toBe(422);
    expect(cambios()).toEqual([]);
    st.conContrasena = false;
    expect((await acciones.contrasena()).status).toBe(409);
    expect(st.pasos.some((p) => p.que === "delete")).toBe(false);
  });

  it("la temporal es larga, sin letras confusas y distinta cada vez", () => {
    const varias = Array.from({ length: 50 }, contrasenaTemporal);
    for (const c of varias) expect(c).toMatch(/^[a-km-zA-HJ-NP-Z2-9]{14}$/);
    expect(new Set(varias).size).toBe(50);
  });
});

describe("las conexiones en tiempo real", () => {
  it("se cierran después de guardar, y solo las de esa cuenta", async () => {
    const otra = vi.fn(() => void st.pasos.push({ que: "cerrar" }));
    const mia = vi.fn();
    const quitar = [registrarConexion("usr_otra", otra), registrarConexion("usr_yo", mia)];
    for (const accion of Object.values(acciones)) {
      st.pasos = [];
      otra.mockClear();
      expect((await accion()).status).toBe(200);
      expect(otra).toHaveBeenCalledTimes(1);
      expect(st.pasos.slice(-2).map((p) => p.que)).toEqual(["commit", "cerrar"]);
    }
    expect(mia).not.toHaveBeenCalled();
    quitar.forEach((q) => q());
  });

  it("no se cierran sin permiso ni si la base falla", async () => {
    const cerrar = vi.fn();
    const quitar = registrarConexion("usr_otra", cerrar);
    st.cuenta = { userId: "usr_otra", role: "owner" };
    await acciones.borrar();
    st.cuenta = { userId: "usr_otra", role: "member" };
    st.falla = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await acciones.borrar()).status).toBe(500);
    expect(cerrar).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    quitar();
  });

  it("una cuenta borrada deja de recibir mensajes con la página abierta", async () => {
    st.session = { userId: "usr_otra", organizationId: "org_1", role: "member" };
    const lector = (await abrirEventos(new Request("http://localhost/api/events"))).body!.getReader();
    const texto = async () => new TextDecoder().decode((await lector.read()).value);
    expect(await texto()).toContain("conectado");
    publish("org_1", { type: "booking.updated", data: { bookingId: "antes" } });
    expect(await texto()).toContain("antes");

    st.session = { userId: "usr_yo", organizationId: "org_1", role: "owner" };
    expect((await acciones.borrar()).status).toBe(200);
    publish("org_1", { type: "booking.updated", data: { bookingId: "despues" } });
    expect(await lector.read()).toEqual({ done: true, value: undefined });
  });
});

describe("borrar", () => {
  it("borra solo esa cuenta", async () => {
    expect((await acciones.borrar()).status).toBe(200);
    expect(cambios()).toHaveLength(1);
    expect(cambios()[0]!.tabla).toBe(schema.user);
    expect(params(cambios()[0]!.where)).toEqual(["usr_otra"]);
  });
});

describe("Ajustes → Equipo", () => {
  it("dice qué cuentas se pueden administrar, sin mandar el id de usuario", async () => {
    const createdAt = new Date("2026-11-30T00:00:00Z");
    st.lista = [
      { id: "mem_yo", userId: "usr_yo", role: "owner", name: "Yo", email: "yo@example.com", createdAt },
      { id: "mem_a", userId: "usr_a", role: "admin", name: "Ana", email: "ana@example.com", createdAt },
    ];
    const { members } = (await (await listar()).json()) as { members: Record<string, unknown>[] };
    expect(members.map((m) => m.administrable)).toEqual([false, true]);
    expect(JSON.stringify(members)).not.toContain("usr_");
  });

  it("al administrador no le lista la cuenta del power user", async () => {
    await listar();
    expect(params(st.pasos[0]!.where)).toEqual(["org_1"]);
    st.session = { ...st.session, role: "admin" };
    await listar();
    expect(params(st.pasos[1]!.where)).toEqual(["org_1", "owner"]);
    expect(new PgDialect().sqlToQuery(st.pasos[1]!.where as SQL).sql).toContain("<>");
  });

  it("solo ofrece cambiar el tipo a quien puede", () => {
    const pintar = (puedeCambiarTipo: boolean) =>
      renderToStaticMarkup(
        React.createElement(CuentaAcciones, {
          cuenta: { id: "mem_a", role: "member", name: "Ana", email: "ana@example.com" },
          puedeCambiarTipo,
          onCambio: () => {},
        })
      );
    expect(pintar(true)).toContain("Guardar tipo");
    expect(pintar(false)).not.toContain("Guardar tipo");
    for (const html of [pintar(true), pintar(false)]) {
      expect(html).toContain("Restablecer contraseña");
      expect(html).toContain("Borrar cuenta");
      // La confirmación no sale hasta pedirla.
      expect(html).not.toContain("No se puede deshacer");
    }
  });
});
