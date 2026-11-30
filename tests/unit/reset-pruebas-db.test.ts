import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * El borrado de verdad, contra un Postgres desechable. No corre solo:
 *
 *   docker run --rm -d --name reset-pruebas-tmp -p 127.0.0.1:55439:5432 \
 *     -e POSTGRES_PASSWORD=tmp -e POSTGRES_DB=reset_pruebas_test postgres:16-alpine
 *   DATABASE_URL=<esa base> pnpm db:migrate
 *   RESET_TEST_DATABASE_URL=<esa base> pnpm vitest run tests/unit/reset-pruebas-db.test.ts
 *
 * Solo acepta una base local llamada `reset_pruebas_test`: nunca la de producción.
 */
const url = process.env.RESET_TEST_DATABASE_URL;

function exigirBaseDesechable(valor: string) {
  const u = new URL(valor);
  if (!["127.0.0.1", "localhost"].includes(u.hostname) || u.pathname !== "/reset_pruebas_test") {
    throw new Error("Esta prueba BORRA datos: solo corre en una base local reset_pruebas_test");
  }
}

describe.skipIf(!url)("reset-pruebas contra Postgres", () => {
  const ORG = "org_reset";
  const DUENO = "525512345678";
  const CLIENTE = "528199999999";
  const LAB = "525587654321";
  let db: ReturnType<typeof import("@/lib/db").getDb>;
  let s: typeof import("@/lib/db").schema;
  let m: typeof import("@/server/reset-pruebas");

  const hace = (min: number) => new Date(Date.now() - min * 60_000);

  async function sembrar(id: string, identidad: string, dias: number, isTest = false) {
    const base = { organizationId: ORG, conversationId: `conv_${id}` };
    await db.insert(s.contact).values({
      id: `con_${id}`,
      organizationId: ORG,
      waIdentity: identidad,
      phone: identidad,
      name: "Nombre capturado",
      nameSource: "agente",
      notes: "nota",
      ficha: { negocio: "barbería" },
      source: "referido",
      aiPaused: true,
      archivedAt: hace(1),
    });
    await db.insert(s.conversation).values({
      id: base.conversationId,
      organizationId: ORG,
      contactId: `con_${id}`,
      isTest,
      aiEnabled: false,
      handoffAt: hace(5),
      handoffReason: "cliente",
      lastInboundAt: hace(0),
      unreadCount: 3,
    });
    await db.insert(s.mediaAsset).values({
      id: `med_${id}`,
      organizationId: ORG,
      kind: "image",
      fetchStatus: "available",
    });
    await db.insert(s.message).values([
      {
        id: `msg_${id}_1`,
        ...base,
        direction: "in",
        text: "Hola",
        createdAt: hace(60),
        mediaAssetId: `med_${id}`,
      },
      { id: `msg_${id}_2`, ...base, direction: "out", text: "¿Qué tal?", createdAt: hace(59) },
      { id: `msg_${id}_3`, ...base, direction: "in", text: " /Reset\n", createdAt: hace(0.1) },
    ]);
    await db.insert(s.conversationNote).values({ id: `not_${id}`, ...base, texto: "nota" });
    await db
      .insert(s.offeredSlot)
      .values({ id: `slo_${id}`, ...base, startUtc: hace(-60), label: "x" });
    await db.insert(s.iaVuelta).values({ id: `via_${id}`, ...base, motivo: "sin_equipo" });
    await db
      .insert(s.adAttribution)
      .values({ id: `ada_${id}`, ...base, contactId: `con_${id}`, raw: {} });
    await db.insert(s.conversionEvent).values({
      id: `cev_${id}`,
      ...base,
      attributionId: `ada_${id}`,
      eventName: "Lead",
    });
    await db.insert(s.lead).values({
      id: `lead_${id}`,
      organizationId: ORG,
      contactId: `con_${id}`,
      stageId: "etapa_2",
    });
    await db.insert(s.booking).values({
      id: `bok_${id}`,
      ...base,
      contactId: `con_${id}`,
      leadId: `lead_${id}`,
      scheduledAt: new Date(Date.now() + dias * 86_400_000),
      durationMinutes: 15,
    });
    await db.execute(
      sql`INSERT INTO agencia_termometro VALUES (${`ter_${id}`}, ${ORG}, ${base.conversationId})`
    );
    await db.insert(s.dispatch).values({
      id: `dis_${id}`,
      ...base,
      status: "en_vuelo",
      firstMessageAt: hace(0),
      lastMessageAt: hace(0),
    });
  }

  /** Foto completa de lo que cuelga de un contacto. */
  async function foto(id: string) {
    const conv = `conv_${id}`;
    const filas = async (tabla: string, columna: string, valor: string) => [
      ...((await db.execute(
        sql`SELECT * FROM ${sql.identifier(tabla)} WHERE ${sql.identifier(columna)} = ${valor} ORDER BY id`
      )) as unknown as Record<string, unknown>[]),
    ];
    return {
      contact: await filas("contact", "id", `con_${id}`),
      conversation: await filas("conversation", "id", conv),
      message: await filas("message", "conversation_id", conv),
      media: await filas("media_asset", "id", `med_${id}`),
      note: await filas("conversation_note", "conversation_id", conv),
      slot: await filas("offered_slot", "conversation_id", conv),
      vuelta: await filas("ia_vuelta", "conversation_id", conv),
      ad: await filas("ad_attribution", "conversation_id", conv),
      conversion: await filas("conversion_event", "conversation_id", conv),
      booking: await filas("booking", "contact_id", `con_${id}`),
      lead: await filas("lead", "contact_id", `con_${id}`),
      termometro: await filas("agencia_termometro", "conversation_id", conv),
      dispatch: await filas("dispatch", "conversation_id", conv),
    };
  }

  beforeAll(async () => {
    exigirBaseDesechable(url!);
    vi.stubEnv("DATABASE_URL", url!);
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
    vi.stubEnv("BETTER_AUTH_SECRET", "solo-para-pruebas-locales");
    vi.stubEnv("ENCRYPTION_KEY", Buffer.alloc(32, 1).toString("base64"));
    vi.stubEnv("META_WEBHOOK_VERIFY_TOKEN", "solo-pruebas");
    // A propósito en formato 521 y con el contacto del Laboratorio en la lista.
    vi.stubEnv("RESET_BORRA_NUMEROS", `5215512345678, ${LAB}`);
    const base = await import("@/lib/db");
    db = base.getDb();
    s = base.schema;
    m = await import("@/server/reset-pruebas");

    await db.execute(sql`CREATE TABLE IF NOT EXISTS agencia_termometro (
      id text PRIMARY KEY, organization_id text NOT NULL, conversation_id text NOT NULL)`);
    await db.execute(sql`DELETE FROM agencia_termometro`);
    await db.execute(sql`DELETE FROM lead WHERE organization_id = ${ORG}`);
    await db.delete(s.organization).where(eq(s.organization.id, ORG));
    await db.insert(s.organization).values({
      id: ORG,
      name: "Prueba",
      slug: "reset",
      createdAt: new Date(),
    } as typeof s.organization.$inferInsert);
    await db.insert(s.pipelineStage).values([
      { id: "etapa_1", organizationId: ORG, name: "Nuevo", position: 0, kind: "open" },
      { id: "etapa_2", organizationId: ORG, name: "Interesado", position: 1, kind: "open" },
    ] as (typeof s.pipelineStage.$inferInsert)[]);
    await sembrar("dueno", DUENO, 1);
    await sembrar("cliente", CLIENTE, 2);
    await sembrar("lab", LAB, 3, true);
  });

  afterAll(async () => {
    if (db) await (await import("@/lib/db")).getSql().end();
    vi.unstubAllEnvs();
  });

  it("un cliente que escribe /reset no pierde ni cambia nada", async () => {
    const antes = await foto("cliente");
    expect(
      await m.reactivarSiEsReset({
        organizationId: ORG,
        conversationId: "conv_cliente",
        contact: { channel: "whatsapp", waIdentity: CLIENTE },
        text: "/reset",
      })
    ).toBe(false);
    expect(await m.borrarDatosDePrueba(ORG, "conv_cliente")).toBe(false);
    expect(await foto("cliente")).toEqual(antes);
  });

  it("el Laboratorio no se borra aunque su número esté en la lista", async () => {
    const antes = await foto("lab");
    expect(await m.borrarDatosDePrueba(ORG, "conv_lab")).toBe(false);
    expect(await foto("lab")).toEqual(antes);
  });

  it("otra organización o un /reset de hace rato no borran nada", async () => {
    const antes = await foto("dueno");
    expect(await m.borrarDatosDePrueba("otra_org", "conv_dueno")).toBe(false);
    expect(await m.borrarDatosDePrueba(ORG, "conv_dueno", hace(-60))).toBe(false);
    expect(await foto("dueno")).toEqual(antes);
  });

  it("con la IA en pausa, el /reset del dueño la reactiva sin borrar nada", async () => {
    const antes = await foto("dueno");
    expect(
      await m.reactivarSiEsReset({
        organizationId: ORG,
        conversationId: "conv_dueno",
        contact: { channel: "whatsapp", waIdentity: DUENO },
        text: "/reset",
      })
    ).toBe(true);
    const despues = await foto("dueno");
    expect(despues.conversation[0]).toMatchObject({ ai_enabled: true, handoff_at: null });
    expect({ ...despues, conversation: null }).toEqual({ ...antes, conversation: null });
  });

  it("borra lo del dueño, conserva lo que pide la confirmación y no toca a nadie más", async () => {
    const cliente = await foto("cliente");
    const lab = await foto("lab");
    const antes = await foto("dueno");
    expect(await m.borrarDatosDePrueba(ORG, "conv_dueno")).toBe(true);
    const d = await foto("dueno");

    expect(d.message.map((x) => x.id)).toEqual(["msg_dueno_3"]);
    for (const vacia of [
      "media",
      "note",
      "slot",
      "vuelta",
      "ad",
      "conversion",
      "booking",
      "termometro",
    ] as const) {
      expect(d[vacia], vacia).toEqual([]);
    }
    expect(d.contact[0]).toMatchObject({
      name: DUENO,
      name_source: "perfil",
      notes: null,
      ficha: null,
      source: null,
      ai_paused: false,
      archived_at: null,
    });
    expect(d.conversation[0]).toMatchObject({
      ai_enabled: true,
      handoff_at: null,
      unread_count: 0,
      last_inbound_at: antes.conversation[0]!.last_inbound_at,
    });
    expect(d.dispatch).toEqual(antes.dispatch);
    expect(d.lead).toHaveLength(1);
    expect(d.lead[0]).toMatchObject({ stage_id: "etapa_1" });
    expect(d.lead[0]!.id).not.toBe("lead_dueno");
    const eventos = await db
      .select()
      .from(s.leadStageEvent)
      .where(
        and(
          eq(s.leadStageEvent.organizationId, ORG),
          eq(s.leadStageEvent.contactId, "con_dueno")
        )
      );
    expect(eventos).toHaveLength(1);

    expect(await foto("cliente")).toEqual(cliente);
    expect(await foto("lab")).toEqual(lab);
  });

  it("se puede repetir", async () => {
    expect(await m.borrarDatosDePrueba(ORG, "conv_dueno")).toBe(true);
    const d = await foto("dueno");
    expect(d.message).toHaveLength(1);
    expect(d.lead).toHaveLength(1);
  });
});
