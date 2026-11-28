import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * TrevinoAI — Equipo: el propietario puede crear administradores (el usuario
 * del revisor de Meta) y quitar cuentas. Aquí, las reglas que se deciden
 * antes de tocar la BD.
 */
const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  requireSession: mocks.session,
}));

import { DELETE, POST } from "@/app/api/settings/team/route";

const req = (method: string, body: unknown) =>
  new Request("https://crm.ejemplo.test/api/settings/team", {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  mocks.session.mockReset();
});

describe("equipo: administradores y bajas", () => {
  it("solo el propietario quita cuentas", async () => {
    mocks.session.mockResolvedValue({ organizationId: "org_1", userId: "u2", role: "admin" });
    const res = await DELETE(req("DELETE", { memberId: "mem_1" }));
    expect(res.status).toBe(403);
  });

  it("el rol solo puede ser miembro o administrador, nunca propietario", async () => {
    mocks.session.mockResolvedValue({ organizationId: "org_1", userId: "u1", role: "owner" });
    const res = await POST(
      req("POST", { name: "Revisor", email: "revisor@ejemplo.test", password: "12345678", role: "owner" })
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });
});
