import { z } from "zod";
import { parseBody, withAuth } from "@/lib/api";
import { avisarCambio } from "@/server/agenda/aviso-cliente";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  cancelBooking,
  markBookingStatus,
  reopenBooking,
  rescheduleBooking,
  retryMeetingLink,
} from "@/server/agenda/service";
import { bookingErrorResponse } from "@/server/agenda/http";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("reschedule"),
    startUtc: z.string().min(1),
    /** Barbería — con quién queda; ausente ⇒ con el mismo, null ⇒ con quien esté libre. */
    barberoId: z.string().min(1).nullish(),
    /** Barbería — solo bloqueos: ya vio las citas de ese horario. */
    aunqueHayaCitas: z.boolean().optional(),
    /** Barbería — avisarle al cliente por WhatsApp, después de guardar. */
    avisar: z.boolean().optional(),
  }),
  z.object({ action: z.literal("cancel"), avisar: z.boolean().optional() }),
  z.object({
    action: z.literal("status"),
    status: z.enum(["realizada", "no_show"]),
  }),
  /** Barbería — «Deshacer»: vuelve a quedar agendada. */
  z.object({ action: z.literal("reopen") }),
  z.object({ action: z.literal("retry_link") }),
]);

/**
 * 015 — Reprogramar, cancelar (idempotente), marcar el resultado, deshacerlo o
 * reintentar el enlace que el proveedor no entregó. Lo usa solo la pantalla.
 */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  try {
    switch (body.data.action) {
      case "reschedule": {
        const result = await rescheduleBooking({
          organizationId: session.organizationId,
          bookingId: id,
          startUtc: body.data.startUtc,
          barberoId: body.data.barberoId,
          delPersonal: true,
          aunqueHayaCitas: body.data.aunqueHayaCitas === true,
        });
        const aviso = body.data.avisar ? await avisarCambio(result.booking, "movida") : null;
        return Response.json({ ok: true, label: result.label, aviso });
      }
      case "cancel": {
        const cancelada = await cancelBooking({
          organizationId: session.organizationId,
          bookingId: id,
        });
        // Si ya estaba cancelada, no se vuelve a avisar.
        const aviso =
          body.data.avisar && cancelada ? await avisarCambio(cancelada, "cancelada") : null;
        return Response.json({ ok: true, aviso });
      }
      case "status": {
        await markBookingStatus({
          organizationId: session.organizationId,
          bookingId: id,
          status: body.data.status,
        });
        return Response.json({ ok: true });
      }
      case "reopen": {
        await reopenBooking({
          organizationId: session.organizationId,
          bookingId: id,
        });
        return Response.json({ ok: true });
      }
      case "retry_link": {
        const result = await retryMeetingLink({
          organizationId: session.organizationId,
          bookingId: id,
        });
        return Response.json({
          ok: true,
          meetingLink: result.meetingLink,
          linkPending: result.linkPending,
        });
      }
    }
  } catch (err) {
    return bookingErrorResponse(err);
  }
});
