import { desc, eq } from "drizzle-orm";
import {
  SIN_CHAT,
  SIN_VENTANA,
  textoDeCambio,
  type AvisoDto,
  type CambioDeCita,
  type PuedeAvisarDto,
} from "@/lib/aviso-cita";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getSettings } from "@/server/agenda/settings";
import { personaDeNotas } from "@/server/barberia/para-quien";
import { SendError, sendText } from "@/server/inbox/send";
import { isWindowOpen } from "@/server/inbox/window";

/**
 * Barbería — avisarle al cliente, por WhatsApp, que el equipo movió o canceló
 * su cita. Solo si quien la cambia lo pide, y siempre DESPUÉS de guardar: si
 * el aviso no sale, el cambio se queda y la pantalla lo dice.
 *
 * Solo con la ventana de 24 horas abierta (sin plantillas). No pausa la IA.
 */

type Cita = typeof schema.booking.$inferSelect;

export async function puedeAvisar(
  organizationId: string,
  bookingId: string
): Promise<PuedeAvisarDto> {
  const [cita] = await getDb()
    .select()
    .from(schema.booking)
    .where(scoped(schema.booking.organizationId, organizationId, eq(schema.booking.id, bookingId)))
    .limit(1);
  const chat = cita ? await chatDe(cita) : null;
  if (!chat) return { puede: false, motivo: SIN_CHAT };
  return isWindowOpen(chat.lastInboundAt)
    ? { puede: true, motivo: null }
    : { puede: false, motivo: SIN_VENTANA };
}

/** Nunca lanza: el cambio de la cita ya está guardado. */
export async function avisarCambio(cita: Cita, cambio: CambioDeCita): Promise<AvisoDto> {
  try {
    const chat = await chatDe(cita);
    if (!chat) return { enviado: false, motivo: SIN_CHAT };
    if (!isWindowOpen(chat.lastInboundAt)) return { enviado: false, motivo: SIN_VENTANA };

    const db = getDb();
    const { organizationId } = cita;
    const [contacto] = cita.contactId
      ? await db
          .select({ name: schema.contact.name })
          .from(schema.contact)
          .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, cita.contactId)))
          .limit(1)
      : [];
    const [barbero] = cita.barberoId
      ? await db
          .select({ name: schema.barbero.name })
          .from(schema.barbero)
          .where(scoped(schema.barbero.organizationId, organizationId, eq(schema.barbero.id, cita.barberoId)))
          .limit(1)
      : [];
    const { timezone } = await getSettings(organizationId);
    await sendText({
      organizationId,
      conversationId: chat.id,
      text: textoDeCambio(
        cambio,
        {
          cliente: contacto?.name ?? null,
          paraQuien: personaDeNotas(cita.notes),
          cuando: cita.scheduledAt,
          barbero: barbero?.name ?? null,
        },
        timezone
      ),
    });
    return { enviado: true, motivo: null };
  } catch (err) {
    console.warn("[citas] no se pudo avisar al cliente:", err instanceof Error ? err.message : err);
    if (err instanceof SendError && err.code === "window_closed") {
      return { enviado: false, motivo: SIN_VENTANA };
    }
    return {
      enviado: false,
      motivo: "No se pudo confirmar que el mensaje saliera: revisa la conversación antes de volver a escribirle.",
    };
  }
}

/** Su chat de WhatsApp: el de la cita o el más reciente. Nunca en pruebas ni en bloqueos. */
async function chatDe(cita: Cita): Promise<{ id: string; lastInboundAt: Date | null } | null> {
  if (cita.isTest || cita.kind !== "session" || !cita.contactId) return null;
  const chats = await getDb()
    .select({ id: schema.conversation.id, lastInboundAt: schema.conversation.lastInboundAt })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        cita.organizationId,
        eq(schema.conversation.contactId, cita.contactId),
        eq(schema.conversation.channel, "whatsapp"),
        eq(schema.conversation.isTest, false)
      )
    )
    .orderBy(desc(schema.conversation.lastMessageAt))
    .limit(5);
  return chats.find((c) => c.id === cita.conversationId) ?? chats[0] ?? null;
}
