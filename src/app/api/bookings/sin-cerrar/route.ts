import { withAuth } from "@/lib/api";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { listBookingsSinCerrar } from "@/server/agenda/queries";

export const dynamic = "force-dynamic";

/** Barbería — citas que ya pasaron y nadie marcó como realizada o no asistió. */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  return Response.json({ bookings: await listBookingsSinCerrar(session.organizationId) });
});
