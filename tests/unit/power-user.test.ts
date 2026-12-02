import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Barbería — tres accesos: power user (`owner`), administrador de la barbería
 * (`admin`) y equipo (`member`). Lo técnico es solo del power user, también si
 * alguien llama a la ruta sin pasar por la pantalla, y nadie puede subirse de
 * rol.
 */

const sesion = vi.hoisted(() => ({ role: "admin" }));
const alta = vi.hoisted(() => ({ roles: [] as unknown[] }));
// Valores de mentira: solo para que arranque el módulo de cuentas.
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
  const actual = async () => ({ userId: "usr_1", organizationId: "org_1", role: sesion.role });
  return { requireSession: actual, getSessionOrNull: actual, UnauthorizedError: class extends Error {} };
});
vi.mock("@/lib/db", async (original) => {
  const real = await original<typeof import("@/lib/db")>();
  // Para el alta de cuentas. Lo demás no debe llegar a la base.
  const db = {
    insert: () => ({
      values: (v: { role: unknown }) => {
        alta.roles.push(v.role);
        return { onConflictDoNothing: async () => {} };
      },
    }),
  };
  return { ...real, getDb: () => db };
});

import { etiquetaRol, rolesQuePuedeCrear } from "@/lib/auth/roles";
import { sinDetallesTecnicos, SIN_DESPACHO, type BrainStatusDto } from "@/lib/brain-status";
import { appNavGroups, settingsSections } from "@/lib/nav";
import { rolPuede } from "@/server/api-v1/acceso";

const SRC = path.resolve(__dirname, "../../src");
type Handler = (req: Request, ctx: unknown) => Promise<Response>;

const RUTAS = [
  "agent/profile", "agent/profile/preset", "kb", "kb/[id]", "kb/size",
  "lab/pregunta", "lab/runs", "lab/runs/[id]", "lab/suggestions/apply",
  "settings/ai", "settings/ai/models", "settings/ai/test",
  "settings/whatsapp", "settings/whatsapp/embedded", "settings/whatsapp/test",
  "settings/webhook", "settings/webhook/eventos", "settings/channels",
  "settings/instagram", "settings/messenger", "settings/tiktok",
  "settings/zoom", "settings/zoom/test", "settings/google", "settings/google/test",
  "settings/capi", "settings/capi/events", "onboarding/status", "seed/demo",
];
const METODOS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

async function llamar(ruta: string, metodo: string, cuerpo: unknown = {}): Promise<Response> {
  const mod = (await import(/* @vite-ignore */ path.join(SRC, "app/api", ruta, "route.ts"))) as Record<string, Handler>;
  const req = new Request("http://localhost/api/x", {
    method: metodo,
    ...(metodo === "GET" ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) }),
  });
  return mod[metodo]!(req, { params: Promise.resolve({ id: "x" }) });
}

beforeEach(() => {
  sesion.role = "admin";
  alta.roles = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("las rutas técnicas", () => {
  it.each(RUTAS)("%s: 403 para el administrador y el equipo, en todos sus métodos", async (ruta) => {
    const mod = (await import(/* @vite-ignore */ path.join(SRC, "app/api", ruta, "route.ts"))) as Record<string, unknown>;
    const metodos = METODOS.filter((m) => typeof mod[m] === "function");
    expect(metodos.length).toBeGreaterThan(0);
    for (const role of ["admin", "member"]) {
      sesion.role = role;
      for (const m of metodos) expect((await llamar(ruta, m)).status, `${role} ${m}`).toBe(403);
    }
  }, 30_000);

  it("plantillas (2026-12-02): el equipo no las crea ni las sincroniza; el administrador sí pasa la puerta", async () => {
    sesion.role = "member";
    expect((await llamar("templates", "POST")).status).toBe(403);
    expect((await llamar("templates/sync", "POST")).status).toBe(403);
    sesion.role = "admin";
    // Cuerpo vacío: lo rechaza la validación (422), no el permiso (403).
    expect((await llamar("templates", "POST")).status).toBe(422);
  });

  it("el power user sí pasa la puerta", async () => {
    sesion.role = "owner";
    // Cuerpo vacío: lo rechaza la validación (422), no el permiso (403).
    expect((await llamar("settings/ai", "PUT")).status).toBe(422);
    expect((await llamar("settings/whatsapp", "PUT")).status).toBe(422);
  });
});

describe("lo del negocio", () => {
  it("el equipo no cambia horario, marca ni cuentas; el administrador sí pasa la puerta", async () => {
    vi.stubEnv("AGENDA", "on");
    const casos: [string, string, unknown][] = [
      ["calendar/settings", "PUT", { weeklyHours: 5 }],
      ["settings/branding", "PUT", {}],
      ["settings/team", "POST", {}],
    ];
    for (const [ruta, metodo, cuerpo] of casos) {
      sesion.role = "member";
      expect((await llamar(ruta, metodo, cuerpo)).status, ruta).toBe(403);
      sesion.role = "admin";
      expect((await llamar(ruta, metodo, cuerpo)).status, ruta).toBe(422);
    }
    sesion.role = "member";
    expect((await llamar("settings/team", "GET")).status).toBe(403);
  });
});

describe("nadie se sube de rol", () => {
  const cuenta = { name: "Ana", email: "ana@example.com", password: "contrasena-de-prueba" };

  it("el administrador solo crea equipo y nadie crea otro power user", async () => {
    expect(rolesQuePuedeCrear("owner")).toEqual(["admin", "member"]);
    expect(rolesQuePuedeCrear("admin")).toEqual(["member"]);
    expect(rolesQuePuedeCrear("member")).toEqual([]);

    expect((await llamar("settings/team", "POST", { ...cuenta, role: "admin" })).status).toBe(403);
    for (const role of ["admin", "owner"]) {
      sesion.role = role;
      expect((await llamar("settings/team", "POST", { ...cuenta, role: "owner" })).status).toBe(422);
    }
    expect(alta.roles).toEqual([]);
  });

  it("el alta guarda el rol elegido, y equipo si no se elige", async () => {
    const auth = await import("@/lib/auth");
    vi.spyOn(auth.getAuth().api, "signUpEmail").mockImplementation((async () => ({
      user: { id: "usr_2" },
    })) as never);
    sesion.role = "owner";
    expect((await llamar("settings/team", "POST", { ...cuenta, role: "admin" })).status).toBe(201);
    sesion.role = "admin";
    expect((await llamar("settings/team", "POST", cuenta)).status).toBe(201);
    expect(alta.roles).toEqual(["admin", "member"]);
  });

  it.each(["create", "update", "update-member-role", "invite-member", "remove-member"])(
    "la ruta de cuentas organization/%s no existe",
    async (accion) => {
      const { getAuth } = await import("@/lib/auth");
      const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
      const res = await getAuth().handler(
        new Request(`${base}/api/auth/organization/${accion}`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: base },
          body: JSON.stringify({
            name: "x", slug: "x", role: "owner", memberId: "m", email: "a@example.com",
            memberIdOrEmail: "m", data: { name: "x" },
          }),
        })
      );
      expect(res.status).toBe(404);
    }
  );

  it("las llaves de la API y las apps conectadas solo le sirven al power user", () => {
    for (const c of ["read", "operate", "configure"]) {
      expect(rolPuede("owner", c)).toBe(true);
      expect(rolPuede("admin", c)).toBe(false);
      expect(rolPuede("member", c)).toBe(false);
    }
    expect(rolPuede("owner", "otra")).toBe(false);
  });
});

describe("lo que ve cada quien", () => {
  const todo = { agenda: true, atribucion: true, instagram: true, messenger: true, tiktok: true, api: true };
  const ajustes = (role?: string) => settingsSections({ ...todo, role }).flatMap((s) => s.links.map((l) => l.href));

  it("el administrador ve su negocio y nada técnico", () => {
    expect(ajustes("admin")).toEqual([
      "/settings/barberos", "/settings/servicios", "/settings/calendar", "/settings/local",
      "/settings/branding", "/settings/appearance", "/settings/templates", "/settings/quick-replies",
      "/settings/team",
    ]);
    const menu = appNavGroups({ agenda: true, role: "admin" }).flatMap((g) => g.items.map((i) => i.href));
    expect(menu).toContain("/onboarding");
    expect(menu).not.toContain("/agent");
  });

  it("el equipo, o alguien sin rol, ve lo mínimo", () => {
    for (const role of ["member", undefined]) {
      expect(ajustes(role)).toEqual(["/settings/appearance", "/settings/quick-replies"]);
      expect(appNavGroups({ role }).map((g) => g.title)).toEqual(["Trabajo", undefined]);
    }
  });

  it("cada pantalla técnica del menú del power user tiene su puerta", () => {
    const tecnicas = ajustes("owner").filter((h) => !ajustes("admin").includes(h));
    expect(tecnicas).toContain("/settings/ai");
    expect(tecnicas).toContain("/settings/whatsapp");
    for (const href of [...tecnicas, "/settings/api/docs", "/agent", "/lab"]) {
      const archivo = path.join(SRC, "app/(app)", href, "page.tsx");
      expect(existsSync(archivo), href).toBe(true);
      expect(readFileSync(archivo, "utf8"), href).toMatch(/await soloPowerUser\(\)|!esPowerUser\(session\.role\)\) notFound/);
    }
  });

  it("Plantillas (con sus avisos automáticos) se abre al administrador, no al equipo", () => {
    const archivo = readFileSync(path.join(SRC, "app/(app)/settings/templates/page.tsx"), "utf8");
    expect(archivo).toMatch(/await soloAdministracion\(\)/);
    expect(ajustes("member")).not.toContain("/settings/templates");
  });

  it("cada rol tiene su nombre", () => {
    expect(["owner", "admin", "member"].map(etiquetaRol)).toEqual(["Power user", "Administrador", "Equipo"]);
  });

  it("el estado del agente llega sin datos del servidor", () => {
    const status: BrainStatusDto = {
      enabled: true,
      aiConfigured: true,
      external: {
        keyConfigured: true,
        lastSeenAt: null,
        active: true,
        health: {
          reachable: false, host: "interno:8000", checkedAt: "2026-11-30T00:00:00Z", problem: "status",
          httpStatus: 503, version: "9.9.9", commit: "abc123", mode: "estándar",
        },
      },
      dispatch: {
        ...SIN_DESPACHO, active: true, host: "interno:8000",
        lastFailure: { at: "2026-11-30T00:00:00Z", detail: "fallo en interno:8000" },
      },
      warning: null,
    };
    const limpio = sinDetallesTecnicos(status);
    expect(JSON.stringify(limpio)).not.toMatch(/interno|9\.9\.9|abc123|503/);
    expect(limpio.external.health!.reachable).toBe(false);
    expect(limpio.dispatch.active).toBe(true);
  });
});
