import { eq, gt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";

/**
 * Barbería — «Eliminar cliente» desde Clientes, para quien administra.
 *
 * Es para el cliente capturado a mano (o por error) que nunca escribió. Se va
 * la persona: sus citas pasadas, su ficha y su lugar en el pipeline caen en
 * cascada. Dos cosas lo detienen:
 *
 * - Si tiene conversación, se borra desde la Bandeja: ese camino también se
 *   lleva los adjuntos y le avisa al cerebro que lo olvide.
 * - Si tiene una cita por venir: borrarla en silencio dejaría al barbero
 *   esperando. Primero se cancela en Citas.
 */
export type ResultadoEliminarContacto =
  | { ok: true }
  | { ok: false; motivo: "no_encontrado" | "tiene_conversacion" }
  | { ok: false; motivo: "cita_pendiente"; cuando: Date };

export async function eliminarContacto(
  organizationId: string,
  contactId: string
): Promise<ResultadoEliminarContacto> {
  return getDb().transaction(async (tx): Promise<ResultadoEliminarContacto> => {
    const [contacto] = await tx
      .select({ id: schema.contact.id })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
      .for("update")
      .limit(1);
    if (!contacto) return { ok: false, motivo: "no_encontrado" };

    const [conversacion] = await tx
      .select({ id: schema.conversation.id })
      .from(schema.conversation)
      .where(
        scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.contactId, contactId))
      )
      .limit(1);
    if (conversacion) return { ok: false, motivo: "tiene_conversacion" };

    const [cita] = await tx
      .select({ cuando: schema.booking.scheduledAt })
      .from(schema.booking)
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          eq(schema.booking.contactId, contactId),
          eq(schema.booking.status, "agendada"),
          gt(schema.booking.scheduledAt, new Date())
        )
      )
      .orderBy(schema.booking.scheduledAt)
      .limit(1);
    if (cita) return { ok: false, motivo: "cita_pendiente", cuando: cita.cuando };

    await tx
      .delete(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)));
    return { ok: true };
  });
}
