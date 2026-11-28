import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizeMx } from "@/lib/meta/client";
import { publish } from "@/server/events/bus";
import { getCredentialsByPhoneNumberId } from "@/server/whatsapp/credentials";
import {
  BSUID_PREFIX,
  getOrCreateContactByIdentity,
  type ResolvedIdentity,
} from "@/server/inbox/identity";
import {
  attachMediaAsset,
  contenidoEntrante,
  getOrCreateConversation,
  mediaInputFrom,
  tipoDeEntrante,
} from "@/server/inbox/ingest";
import { citaDelWebhook } from "@/server/inbox/quotes";
import type {
  WebhookHistoryChunk,
  WebhookMessage,
  WebhookValue,
} from "@/server/inbox/webhook";

/**
 * TrevinoAI — Coexistencia: lo que manda Meta cuando el número sigue en la
 * app de WhatsApp Business del teléfono y se pidió la sincronización
 * (`pedirSincronizacion` en `whatsapp/embedded.ts`).
 *
 * - `smb_app_state_sync`: los contactos de la app. Se dan de alta (o se les
 *   pone el nombre) sin abrir conversación. Un «remove» no borra nada del CRM.
 * - `history`: hasta 180 días de chats 1 a 1 (los grupos no vienen), en
 *   bloques que pueden llegar desordenados. Entran como historia: sin
 *   despertar al agente, sin contar como no leídos y sin pausar la IA.
 *   Idempotentes por `wamid`, como el resto de la ingesta.
 * - `account_update`: avisos de desconexión (PARTNER_REMOVED…) al log.
 *
 * Igual que el webhook: un mensaje raro se salta con aviso, nunca revienta.
 */

type MensajeDelHistorial = WebhookMessage & { history_context?: { status?: string } };
type Hilo = NonNullable<WebhookHistoryChunk["threads"]>[number];

/** 2593109: el negocio no quiso compartir el historial desde la app. */
const HISTORIAL_APAGADO = 2593109;

/** La identidad del cliente del hilo: su teléfono o, si Meta no lo da, su BSUID. */
export function identidadDelHilo(hilo: Hilo): ResolvedIdentity | null {
  const waId = hilo.context?.wa_id?.trim();
  const userId = hilo.context?.user_id?.trim() || null;
  if (waId) {
    const phone = normalizeMx(waId);
    return { identity: phone, phone, waUserId: userId, profileName: null };
  }
  if (userId) {
    return { identity: `${BSUID_PREFIX}${userId}`, phone: null, waUserId: userId, profileName: null };
  }
  return null;
}

/**
 * Quién escribió el mensaje: el cliente (entrante) o el negocio desde la app
 * (saliente). Del cliente si `from` es su teléfono o `from_user_id` su BSUID.
 */
export function direccionDelHistorial(
  msg: MensajeDelHistorial,
  cliente: ResolvedIdentity
): "in" | "out" {
  if (msg.from && cliente.phone && normalizeMx(msg.from) === cliente.phone) return "in";
  if (msg.from_user_id && cliente.waUserId && msg.from_user_id === cliente.waUserId) return "in";
  return "out";
}

/** El estado de Meta (`history_context.status`) en los del CRM. */
export function estadoDelHistorial(
  status: string | undefined,
  direccion: "in" | "out"
): (typeof schema.message.$inferInsert)["status"] {
  switch ((status ?? "").toLowerCase()) {
    case "read":
    case "played":
      return "read";
    case "delivered":
      return "delivered";
    case "sent":
      return "sent";
    case "pending":
      return "pending";
    case "error":
      return "failed";
    default:
      return direccion === "in" ? "delivered" : "sent";
  }
}

export async function processHistoryValue(value: WebhookValue): Promise<void> {
  const phoneNumberId = value.metadata?.phone_number_id;
  if (!phoneNumberId) return;
  const credentials = await getCredentialsByPhoneNumberId(phoneNumberId);
  if (!credentials) {
    console.warn(`[coexistencia] historial para phone_number_id desconocido (${phoneNumberId}): descartado`);
    return;
  }
  const organizationId = credentials.organizationId;

  for (const bloque of value.history ?? []) {
    for (const e of bloque.errors ?? []) {
      if (e.code === HISTORIAL_APAGADO) {
        console.log("[coexistencia] el negocio no compartió su historial desde la app: solo llegarán mensajes nuevos");
      } else {
        console.warn(`[coexistencia] Meta reportó un error en el historial (${e.code ?? "?"})`);
      }
    }
    const m = bloque.metadata;
    let mensajes = 0;
    for (const hilo of bloque.threads ?? []) {
      try {
        mensajes += await importarHilo(organizationId, hilo);
      } catch (err) {
        console.error(
          `[coexistencia] no se pudo importar un hilo del historial:`,
          err instanceof Error ? err.message : err
        );
      }
    }
    console.log(
      `[coexistencia] historial fase ${m?.phase ?? "?"} bloque ${m?.chunk_order ?? "?"} (${m?.progress ?? "?"}%): ${bloque.threads?.length ?? 0} chats, ${mensajes} mensajes nuevos`
    );
  }
}

/** Importa un hilo; devuelve cuántos mensajes nuevos guardó. */
async function importarHilo(organizationId: string, hilo: Hilo): Promise<number> {
  const cliente = identidadDelHilo(hilo);
  if (!cliente) {
    console.warn("[coexistencia] hilo del historial sin teléfono ni BSUID: descartado");
    return 0;
  }
  const mensajes = hilo.messages ?? [];
  if (!mensajes.length) return 0;

  const db = getDb();
  const { contact } = await getOrCreateContactByIdentity(organizationId, cliente);
  const conversation = await getOrCreateConversation(organizationId, contact.id);

  let nuevos = 0;
  let ultimo: Date | null = null;
  let ultimoEntrante: Date | null = null;

  for (const msg of mensajes) {
    const clase = tipoDeEntrante(msg.type);
    // Reacciones, ediciones y avisos del sistema no son mensajes del hilo.
    if (clase !== "normal" && clase !== "sin_vista") continue;
    if (!msg.id) continue;

    const direction = direccionDelHistorial(msg, cliente);
    const waTimestamp = aFecha(msg.timestamp);
    // `media_placeholder` (y lo que no se sabe dibujar) entra sin contenido.
    const contenido = clase === "normal" ? contenidoEntrante(msg) : null;
    const media = clase === "normal" ? mediaInputFrom(msg) : null;

    const inserted = await db
      .insert(schema.message)
      .values({
        id: newId("message"),
        organizationId,
        conversationId: conversation.id,
        waMessageId: msg.id,
        direction,
        type: contenido?.type ?? msg.type,
        text: contenido?.text ?? null,
        status: estadoDelHistorial(msg.history_context?.status, direction),
        // Lo que salió desde la app del teléfono es del dueño, como los ecos.
        ...(direction === "out" ? { origin: "manual" as const } : {}),
        replyToWaMessageId: citaDelWebhook(msg),
        waTimestamp,
      })
      .onConflictDoNothing({ target: [schema.message.waMessageId] })
      .returning();

    const message = inserted[0];
    if (message) {
      nuevos++;
      if (media) await attachMediaAsset(organizationId, message.id, media);
    } else if (media) {
      // Meta manda primero el hueco (`media_placeholder`) y luego, en otro
      // bloque, el mismo mensaje con su archivo (si es de los últimos 14 días).
      await completarAdjunto(organizationId, msg.id, contenido, media);
    }

    if (!ultimo || waTimestamp > ultimo) ultimo = waTimestamp;
    if (direction === "in" && (!ultimoEntrante || waTimestamp > ultimoEntrante)) {
      ultimoEntrante = waTimestamp;
    }
  }

  if (ultimo) {
    // `greatest`: un bloque viejo que llega tarde no retrocede las marcas, y
    // la ventana de 24 h queda donde la dejó el cliente de verdad.
    const c = schema.conversation;
    const ts = ultimo.toISOString();
    const tsIn = ultimoEntrante?.toISOString();
    await db
      .update(c)
      .set({
        lastMessageAt: sql`greatest(coalesce(${c.lastMessageAt}, ${ts}::timestamp), ${ts}::timestamp)`,
        ...(tsIn
          ? {
              lastInboundAt: sql`greatest(coalesce(${c.lastInboundAt}, ${tsIn}::timestamp), ${tsIn}::timestamp)`,
            }
          : {}),
        updatedAt: new Date(),
      })
      .where(scoped(c.organizationId, organizationId, eq(c.id, conversation.id)));
    publish(organizationId, {
      type: "conversation.updated",
      data: { conversation: { id: conversation.id } },
    });
  }
  return nuevos;
}

/** Le pone el archivo a un mensaje que entró como `media_placeholder`. */
async function completarAdjunto(
  organizationId: string,
  waMessageId: string,
  contenido: { type: string; text: string | null } | null,
  media: NonNullable<ReturnType<typeof mediaInputFrom>>
): Promise<void> {
  const db = getDb();
  const m = schema.message;
  const [fila] = await db
    .select({ id: m.id, type: m.type, mediaAssetId: m.mediaAssetId })
    .from(m)
    .where(scoped(m.organizationId, organizationId, eq(m.waMessageId, waMessageId)))
    .limit(1);
  if (!fila || fila.mediaAssetId || fila.type !== "media_placeholder") return;
  await db
    .update(m)
    .set({ type: contenido?.type ?? media.kind, text: contenido?.text ?? null })
    .where(eq(m.id, fila.id));
  await attachMediaAsset(organizationId, fila.id, media);
}

export async function processStateSyncValue(value: WebhookValue): Promise<void> {
  const phoneNumberId = value.metadata?.phone_number_id;
  if (!phoneNumberId) return;
  const credentials = await getCredentialsByPhoneNumberId(phoneNumberId);
  if (!credentials) {
    console.warn(`[coexistencia] contactos para phone_number_id desconocido (${phoneNumberId}): descartados`);
    return;
  }
  let altas = 0;
  for (const item of value.state_sync ?? []) {
    if (item.type !== "contact" || item.action !== "add") continue;
    const phoneRaw = item.contact?.phone_number?.trim();
    const userId = item.contact?.user_id?.trim() || null;
    if (!phoneRaw && !userId) continue;
    const phone = phoneRaw ? normalizeMx(phoneRaw) : null;
    const nombre = item.contact?.full_name?.trim() || item.contact?.first_name?.trim() || null;
    try {
      await getOrCreateContactByIdentity(credentials.organizationId, {
        identity: phone ?? `${BSUID_PREFIX}${userId}`,
        phone,
        waUserId: userId,
        profileName: nombre,
      });
      altas++;
    } catch (err) {
      console.warn(
        "[coexistencia] no se pudo guardar un contacto de la app:",
        err instanceof Error ? err.message : err
      );
    }
  }
  console.log(`[coexistencia] contactos de la app: ${altas} guardados o actualizados`);
}

/** Desconexiones y reconexiones de la coexistencia, al log (sin datos del cliente). */
export function processAccountUpdate(wabaId: string | null, value: WebhookValue): void {
  const evento = value.event;
  if (!evento) return;
  const info = value.disconnection_info;
  const detalle = info ? ` (motivo ${info.reason ?? "?"}, lo inició ${info.initiated_by ?? "?"})` : "";
  const msg = `[coexistencia] account_update ${evento} en la WABA ${wabaId ?? "?"}${detalle}`;
  if (evento === "PARTNER_REMOVED" || evento === "ACCOUNT_OFFBOARDED") console.warn(msg);
  else console.log(msg);
}

function aFecha(timestamp: string | undefined): Date {
  const n = Number(timestamp);
  if (Number.isFinite(n) && n > 0) return new Date(n * 1000);
  return new Date();
}
