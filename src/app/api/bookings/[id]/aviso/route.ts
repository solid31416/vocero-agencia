import { withAuth } from "@/lib/api";
import { puedeAvisar } from "@/server/agenda/aviso-cliente";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

/** Barbería — ¿se le puede avisar al cliente por WhatsApp? Solo lee; no manda nada. */
export const GET = withAuth(async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const { id } = await ctx.params;
  return Response.json(await puedeAvisar(session.organizationId, id));
});
