import { z } from "zod";
import { parseBody } from "@/lib/api";
import { guardAgendaDelBot } from "@/server/agenda/bot-guard";
import { bookingErrorResponse } from "@/server/agenda/http";
import { cancelForConversation } from "@/server/agenda/service";

export const dynamic = "force-dynamic";

/**
 * Barbería — cancelar una cita por venir, para quien conduce la conversación.
 *
 * Son dos pasos, para que se cancele la que el cliente confirmó y no otra:
 *  1. Sin `confirmed`: dice cuál sería (`cancelled: false`) y no cambia nada.
 *     Con esos datos se le pregunta al cliente.
 *  2. Con `confirmed` (el id y la hora que devolvió el paso 1): la cancela.
 *     Si el equipo la movió mientras tanto, 409 `booking_changed` y no cambia
 *     nada. Repetirlo no falla.
 */
const schema = z.object({
  conversationId: z.string().min(1),
  /** Cuál, por persona. Obligatorio si hay más de una por venir. */
  paraQuien: z.string().trim().max(60).nullish(),
  confirmed: z
    .object({ bookingId: z.string().min(1), startUtc: z.string().datetime() })
    .nullish(),
});

export async function POST(req: Request) {
  const gate = await guardAgendaDelBot(req);
  if ("response" in gate) return gate.response;

  const body = await parseBody(req, schema);
  if (!body.ok) return body.response;

  try {
    return Response.json(
      await cancelForConversation({
        organizationId: gate.organizationId,
        conversationId: body.data.conversationId,
        paraQuien: body.data.paraQuien ?? null,
        confirmada: body.data.confirmed ?? null,
      })
    );
  } catch (err) {
    return bookingErrorResponse(err);
  }
}
