import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Módulo de la agencia — la Biblioteca de punta a punta contra un Postgres
 * desechable, con Meta simulada. Se corre igual que
 * `reset-pruebas-db.test.ts` (misma base y misma variable); los dos archivos,
 * uno a la vez.
 */
const url = process.env.RESET_TEST_DATABASE_URL;

const { graphRequest, uploadGraphMedia } = vi.hoisted(() => ({
  graphRequest: vi.fn(),
  uploadGraphMedia: vi.fn(),
}));

vi.mock("@/lib/meta/client", async (original) => ({
  ...(await original<typeof import("@/lib/meta/client")>()),
  graphRequest,
}));
vi.mock("@/server/whatsapp/media", async (original) => ({
  ...(await original<typeof import("@/server/whatsapp/media")>()),
  uploadGraphMedia,
}));
vi.mock("@/server/whatsapp/credentials", async (original) => ({
  ...(await original<typeof import("@/server/whatsapp/credentials")>()),
  getCredentialsByOrg: async (organizationId: string) => ({
    organizationId,
    phoneNumberId: "1",
    token: "solo-pruebas",
    status: "connected",
  }),
}));
vi.mock("@/server/bot/auth", () => ({
  requireBotKey: () => null,
  resolveInstanceOrg: async () => "org_bib",
}));

describe.skipIf(!url)("biblioteca contra Postgres", () => {
  const ORG = "org_bib";
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const carpeta = mkdtempSync(path.join(os.tmpdir(), "biblioteca-"));
  let db: ReturnType<typeof import("@/lib/db").getDb>;
  let s: typeof import("@/lib/db").schema;
  let store: typeof import("@/server/biblioteca/store");
  let agente: typeof import("@/server/biblioteca/agente");
  let POST: typeof import("@/app/api/bot/biblioteca/route").POST;

  async function conversacion(id: string, extra: Record<string, unknown> = {}) {
    await db.insert(s.contact).values({
      id: `con_${id}`,
      organizationId: ORG,
      waIdentity: `5255000${id.length}${id.charCodeAt(0)}${id.charCodeAt(1)}`,
      phone: "525500000000",
      name: id,
    });
    await db.insert(s.conversation).values({
      id: `conv_${id}`,
      organizationId: ORG,
      contactId: `con_${id}`,
      lastInboundAt: new Date(),
      ...extra,
    });
  }

  async function mandar(id: string, extra: Record<string, unknown> = {}) {
    const res = await POST(
      new Request("http://crm.test/api/bot/biblioteca", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: `conv_${id}`, giro: "Barberías", ...extra }),
      })
    );
    const cuerpo = await res.json().catch(() => null);
    return { status: res.status, cuerpo, codigo: cuerpo?.error?.code as string | undefined };
  }

  const mensajes = (id: string) =>
    db.select().from(s.message).where(eq(s.message.conversationId, `conv_${id}`));
  const herramientas = (tools: string[] | null) =>
    db
      .update(s.agentProfile)
      .set({ tools } as Partial<typeof s.agentProfile.$inferInsert>)
      .where(eq(s.agentProfile.organizationId, ORG));

  beforeAll(async () => {
    const u = new URL(url!);
    if (!["127.0.0.1", "localhost"].includes(u.hostname) || u.pathname !== "/reset_pruebas_test") {
      throw new Error("Esta prueba BORRA datos: solo corre en una base local reset_pruebas_test");
    }
    vi.stubEnv("DATABASE_URL", url!);
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    vi.stubEnv("BETTER_AUTH_SECRET", "solo-para-pruebas-locales");
    vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
    vi.stubEnv("META_WEBHOOK_VERIFY_TOKEN", "solo-pruebas");
    vi.stubEnv("MEDIA_DIR", carpeta);
    vi.stubEnv("BIBLIOTECA", "on");
    const base = await import("@/lib/db");
    db = base.getDb();
    s = base.schema;
    store = await import("@/server/biblioteca/store");
    agente = await import("@/server/biblioteca/agente");
    ({ POST } = await import("@/app/api/bot/biblioteca/route"));

    await db.delete(s.organization).where(eq(s.organization.id, ORG));
    await db.insert(s.organization).values({
      id: ORG,
      name: "Prueba",
      slug: "biblioteca",
      createdAt: new Date(),
    } as typeof s.organization.$inferInsert);
    await db.insert(s.agentProfile).values({
      id: "agp_bib",
      organizationId: ORG,
      name: "Dani",
    } as typeof s.agentProfile.$inferInsert);
    for (const giro of ["Barberías", "General"]) {
      await store.crearArchivo({
        organizationId: ORG,
        titulo: `Ejemplo ${giro}`,
        giro,
        mime: "image/png",
        nombreArchivo: "ejemplo.png",
        data: PNG,
        creadoPor: null,
      });
    }
  });

  beforeEach(async () => {
    graphRequest.mockReset().mockImplementation(async () => ({
      messages: [{ id: `wamid.${Math.random()}` }],
    }));
    uploadGraphMedia.mockReset().mockResolvedValue("media_1");
    await herramientas(["ficha", "biblioteca"]);
  });

  afterAll(async () => {
    if (db) {
      await db.execute(sql`DELETE FROM organization WHERE id = ${ORG}`);
      await (await import("@/lib/db")).getSql().end();
    }
    rmSync(carpeta, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  it("sin encenderla a mano (perfil sin lista) no se ofrece ni se manda", async () => {
    await conversacion("apagada");
    await herramientas(null);
    expect(await agente.bibliotecaParaElAgente(ORG, "conv_apagada")).toBeNull();
    expect((await mandar("apagada")).codigo).toBe("herramienta_apagada");
    expect(uploadGraphMedia).not.toHaveBeenCalled();
  });

  it("manda el del giro como la IA, sin pausarla, y no lo repite", async () => {
    await conversacion("real");
    const r = await mandar("real");
    expect(r.status).toBe(200);
    expect(r.cuerpo).toMatchObject({ titulo: "Ejemplo Barberías", general: false, status: "sent" });
    expect(uploadGraphMedia.mock.calls[0]![1].data).toEqual(PNG);

    const [m] = await mensajes("real");
    expect(m).toMatchObject({ direction: "out", type: "image", origin: "ai", aiGenerated: true });
    const [conv] = await db
      .select()
      .from(s.conversation)
      .where(eq(s.conversation.id, "conv_real"));
    expect(conv).toMatchObject({ aiEnabled: true, handoffAt: null });

    expect((await mandar("real")).codigo).toBe("ya_enviado");
    expect((await mandar("real", { reenviar: true })).status).toBe(200);
    expect((await mandar("real", { reenviar: true })).codigo).toBe("ya_enviado");
    expect(uploadGraphMedia).toHaveBeenCalledTimes(2);
    expect((await agente.bibliotecaParaElAgente(ORG, "conv_real"))!.enviados).toEqual([
      "Ejemplo Barberías",
    ]);
  });

  it("otro giro recibe el general", async () => {
    await conversacion("gym");
    expect((await mandar("gym", { giro: "Gimnasios" })).cuerpo).toMatchObject({
      titulo: "Ejemplo General",
      general: true,
    });
  });

  it("con la IA en pausa o la ventana cerrada no sale nada", async () => {
    await conversacion("pausa", { aiEnabled: false });
    await conversacion("vieja", { lastInboundAt: new Date(Date.now() - 25 * 3_600_000) });
    expect((await mandar("pausa")).codigo).toBe("ai_paused");
    expect((await mandar("vieja")).codigo).toBe("window_closed");
    expect(uploadGraphMedia).not.toHaveBeenCalled();
    expect(graphRequest).not.toHaveBeenCalled();
  });

  it("en el Laboratorio queda anotado y no toca WhatsApp", async () => {
    await conversacion("lab", { isTest: true });
    expect((await mandar("lab")).status).toBe(200);
    const [m] = await mensajes("lab");
    expect(m!.text).toContain("Ejemplo Barberías");
    expect(uploadGraphMedia).not.toHaveBeenCalled();
    expect(graphRequest).not.toHaveBeenCalled();
  });

  it("si WhatsApp no lo acepta, no cuenta como enviado", async () => {
    await conversacion("falla");
    uploadGraphMedia.mockRejectedValueOnce(new Error("sin red"));
    expect(await mandar("falla")).toMatchObject({ status: 502, codigo: "upload_failed" });
    expect((await mandar("falla")).status).toBe(200);
  });

  it("los de otra organización no se ven, y borrar uno se lleva su archivo", async () => {
    expect(await store.listarArchivos("otra_org")).toEqual([]);
    const gral = (await store.listarArchivos(ORG)).find((a) => a.giro === "General")!;
    expect(await store.borrarArchivo("otra_org", gral.id)).toBe(false);
    expect(await store.leerBinario(ORG, gral.id)).toEqual(PNG);
    expect(await store.borrarArchivo(ORG, gral.id)).toBe(true);
    await expect(store.leerBinario(ORG, gral.id)).rejects.toThrow();
  });

  it("con la bandera apagada, la ruta no existe", async () => {
    vi.stubEnv("BIBLIOTECA", "");
    expect((await mandar("real")).status).toBe(404);
    expect(await agente.bibliotecaParaElAgente(ORG, "conv_real")).toBeNull();
    vi.stubEnv("BIBLIOTECA", "on");
  });
});
