import { and, desc, eq, gte, inArray, isNotNull, lt, notExists, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizeMx } from "@/lib/meta/client";
import { cancelBooking } from "@/server/agenda/service";
import { vaciarFicha } from "@/server/bot/ficha";
import { createLeadForContact } from "@/server/inbox/lead-activity";
import { deleteMediaFile } from "@/server/whatsapp/media";

/**
 * Módulo de la agencia (Treviño AI) — `/reset` borra los datos de prueba.
 *
 * El dueño prueba al agente desde su propio WhatsApp y necesita volver a ser
 * un cliente nuevo las veces que quiera. Sin este módulo, `/reset` reinicia la
 * memoria del cerebro y la etapa, pero el CRM conserva mensajes, ficha y citas.
 *
 * Borrar es irreversible, así que solo pasa si TODO se cumple:
 * 1. El contacto está en `RESET_BORRA_NUMEROS` (vacía = módulo apagado).
 * 2. Es una conversación real de WhatsApp, nunca del Laboratorio.
 * 3. El CRM recibió `/reset` de ESA conversación hace menos de 10 minutos.
 * Además, el cerebro solo llama a `/api/bot/reset` para SU propia lista
 * (`TESTER_WA_IDS`). Si algo falta, el reinicio se comporta como siempre.
 *
 * El contacto y la conversación se conservan (vacíos, con el mismo id): el
 * turno en curso y la confirmación del cerebro cuelgan de ellos.
 */

const COMANDOS = new Set(["/reset", "#reset"]);
export const VIGENCIA_RESET_MS = 10 * 60 * 1000;

/** Tablas de los módulos de la agencia que guardan algo de una conversación. */
export const TABLAS_DE_MODULOS = [
  "agencia_aprende_sugerencia",
  "agencia_aprende_traspaso",
  "agencia_biblioteca_envio",
  "agencia_cotizacion",
  "agencia_cotizacion_toque",
  "agencia_pedido",
  "agencia_espera_aviso",
  "agencia_resumen_traspaso",
  "agencia_seguimiento_envio",
  "agencia_seguimiento_pausa",
  "agencia_termometro",
] as const;

/** Los números autorizados, como los guarda el CRM (solo dígitos, 521… → 52…). */
export function numerosDePrueba(
  valor: string | undefined = process.env.RESET_BORRA_NUMEROS
): Set<string> {
  return new Set(
    (valor ?? "")
      .split(",")
      .map((n) => normalizeMx(n.replace(/\D/g, "")))
      .filter((n) => n.length >= 10)
  );
}

export function esComandoReset(texto: string | null | undefined): boolean {
  return COMANDOS.has((texto ?? "").trim().toLowerCase());
}

type ContactoMinimo = { channel: string; waIdentity: string };

/** Coincidencia exacta por identidad: nunca por nombre ni por terminación. */
export function esContactoDePrueba(
  contacto: ContactoMinimo,
  numeros: Set<string> = numerosDePrueba()
): boolean {
  return contacto.channel === "whatsapp" && numeros.has(normalizeMx(contacto.waIdentity));
}

/**
 * Con la IA en pausa o tras un traspaso, el CRM no despacha al cerebro y el
 * `/reset` no llegaría. Se reactiva antes del despacho, solo para quien prueba.
 */
export async function reactivarSiEsReset(input: {
  organizationId: string;
  conversationId: string;
  contact: ContactoMinimo;
  text: string | null | undefined;
}): Promise<boolean> {
  if (!esComandoReset(input.text) || !esContactoDePrueba(input.contact)) return false;
  await getDb()
    .update(schema.conversation)
    .set({
      aiEnabled: true,
      handoffAt: null,
      handoffReason: null,
      aiPausedUntil: null,
      updatedAt: new Date(),
    })
    .where(
      scoped(
        schema.conversation.organizationId,
        input.organizationId,
        eq(schema.conversation.id, input.conversationId),
        eq(schema.conversation.isTest, false)
      )
    );
  return true;
}

/** Borra lo de un contacto de prueba. `false` = no aplica y no se borró nada. */
export async function borrarDatosDePrueba(
  organizationId: string,
  conversationId: string,
  ahora: Date = new Date()
): Promise<boolean> {
  const numeros = numerosDePrueba();
  if (numeros.size === 0) return false;

  const db = getDb();
  const [fila] = await db
    .select({ conversation: schema.conversation, contact: schema.contact })
    .from(schema.conversation)
    .innerJoin(
      schema.contact,
      and(
        eq(schema.contact.organizationId, schema.conversation.organizationId),
        eq(schema.contact.id, schema.conversation.contactId)
      )
    )
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.id, conversationId)
      )
    )
    .limit(1);
  if (!fila || fila.conversation.isTest || fila.conversation.channel !== "whatsapp") return false;
  if (!esContactoDePrueba(fila.contact, numeros)) return false;
  const { contact } = fila;

  // El `/reset` recibido. Se queda, igual que lo que llegue después de él.
  const [comando] = await db
    .select({ id: schema.message.id, createdAt: schema.message.createdAt })
    .from(schema.message)
    .where(
      scoped(
        schema.message.organizationId,
        organizationId,
        eq(schema.message.conversationId, conversationId),
        eq(schema.message.direction, "in"),
        inArray(sql`lower(btrim(${schema.message.text}, E' \t\r\n'))`, [...COMANDOS]),
        gte(schema.message.createdAt, new Date(ahora.getTime() - VIGENCIA_RESET_MS))
      )
    )
    .orderBy(desc(schema.message.createdAt))
    .limit(1);
  if (!comando) return false;

  // Cancelar primero: es lo que también quita la reunión en Google o Zoom.
  const citas = await db
    .select({ id: schema.booking.id })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.contactId, contact.id),
        eq(schema.booking.status, "agendada"),
        eq(schema.booking.isTest, false)
      )
    );
  for (const cita of citas) await cancelBooking({ organizationId, bookingId: cita.id });

  const archivos = await db.transaction(async (tx) => {
    const previos = scoped(
      schema.message.organizationId,
      organizationId,
      eq(schema.message.conversationId, conversationId),
      lt(schema.message.createdAt, comando.createdAt)
    );
    const deMensajes = await tx
      .selectDistinct({ id: schema.message.mediaAssetId })
      .from(schema.message)
      .where(and(previos, isNotNull(schema.message.mediaAssetId)));
    const deAnuncios = await tx
      .select({ id: schema.adAttribution.imageAssetId })
      .from(schema.adAttribution)
      .where(
        scoped(
          schema.adAttribution.organizationId,
          organizationId,
          eq(schema.adAttribution.contactId, contact.id),
          isNotNull(schema.adAttribution.imageAssetId)
        )
      );
    const candidatos = [
      ...new Set(
        [...deMensajes, ...deAnuncios].map((r) => r.id).filter((id): id is string => Boolean(id))
      ),
    ];

    // Las reacciones de esos mensajes caen en cascada.
    await tx.delete(schema.message).where(previos);
    for (const tabla of [
      schema.offeredSlot,
      schema.iaVuelta,
      schema.conversationNote,
      schema.scheduledFollowup,
      schema.conversionEvent,
    ]) {
      await tx
        .delete(tabla)
        .where(
          scoped(tabla.organizationId, organizationId, eq(tabla.conversationId, conversationId))
        );
    }
    await tx
      .delete(schema.adAttribution)
      .where(
        scoped(
          schema.adAttribution.organizationId,
          organizationId,
          eq(schema.adAttribution.contactId, contact.id)
        )
      );
    // Los recordatorios de cada cita y la bitácora del lead caen en cascada.
    await tx
      .delete(schema.booking)
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          eq(schema.booking.contactId, contact.id),
          eq(schema.booking.isTest, false)
        )
      );
    await tx
      .delete(schema.lead)
      .where(
        scoped(
          schema.lead.organizationId,
          organizationId,
          eq(schema.lead.contactId, contact.id)
        )
      );

    // Estas tablas nacen la primera vez que se usa cada módulo: pueden no existir.
    for (const tabla of TABLAS_DE_MODULOS) {
      const hay = await tx.execute(sql`SELECT to_regclass(${tabla}) IS NOT NULL AS existe`);
      const filas = (Array.isArray(hay) ? hay : (hay as { rows: unknown[] }).rows) as {
        existe: boolean;
      }[];
      if (!filas[0]?.existe) continue;
      await tx.execute(
        sql`DELETE FROM ${sql.identifier(tabla)} WHERE organization_id = ${organizationId} AND conversation_id = ${conversationId}`
      );
    }

    await vaciarFicha(tx, organizationId, contact.id);
    await tx
      .update(schema.contact)
      .set({
        // Vuelve a `perfil`: el siguiente mensaje trae el nombre de WhatsApp.
        name: contact.phone ?? "Contacto de WhatsApp",
        nameSource: "perfil",
        notes: null,
        source: null,
        aiPaused: false,
        archivedAt: null,
        updatedAt: ahora,
      })
      .where(
        scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contact.id))
      );
    // `lastInboundAt` se queda: es la ventana de 24 h para confirmar el reinicio.
    await tx
      .update(schema.conversation)
      .set({
        aiEnabled: true,
        handoffAt: null,
        handoffReason: null,
        aiPausedUntil: null,
        lastTeamOutAt: null,
        unreadCount: 0,
        updatedAt: ahora,
      })
      .where(
        scoped(
          schema.conversation.organizationId,
          organizationId,
          eq(schema.conversation.id, conversationId)
        )
      );

    if (candidatos.length === 0) return [];
    const borrados = await tx
      .delete(schema.mediaAsset)
      .where(
        scoped(
          schema.mediaAsset.organizationId,
          organizationId,
          inArray(schema.mediaAsset.id, candidatos),
          notExists(
            tx
              .select({ uno: sql`1` })
              .from(schema.message)
              .where(eq(schema.message.mediaAssetId, schema.mediaAsset.id))
          ),
          notExists(
            tx
              .select({ uno: sql`1` })
              .from(schema.adAttribution)
              .where(eq(schema.adAttribution.imageAssetId, schema.mediaAsset.id))
          )
        )
      )
      .returning({ id: schema.mediaAsset.id });
    return borrados.map((a) => a.id);
  });

  // Un prospecto nuevo en la primera etapa, con su propia bitácora.
  await createLeadForContact({
    organizationId,
    contactId: contact.id,
    at: ahora,
    source: "sistema",
  });

  // Los archivos, después del commit (igual que al eliminar una conversación).
  const intentos = await Promise.allSettled(
    archivos.map((id) => deleteMediaFile(organizationId, id))
  );
  const fallidos = intentos.filter((r) => r.status === "rejected").length;
  if (fallidos > 0) {
    console.warn(`[reset-pruebas] ${fallidos} de ${archivos.length} adjuntos no se pudieron borrar`);
  }

  // Irreversible: queda cuándo y cuál. Solo ids, nunca el número.
  console.info(`[reset-pruebas] datos de prueba borrados en ${conversationId} (${organizationId})`);
  return true;
}
