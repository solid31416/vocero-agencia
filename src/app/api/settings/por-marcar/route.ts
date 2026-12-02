import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { esperaSchema } from "@/lib/por-marcar";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { guardarEspera, leerEspera } from "@/server/por-marcar/store";

export const dynamic = "force-dynamic";

/** Barbería — el tiempo de espera de Citas → «Por marcar». */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  return Response.json({
    esperaMin: await leerEspera(session.organizationId),
    puedeEditar: canConfigure(session.role),
  });
});

export const PUT = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra cambia el tiempo de espera");
  }
  const body = await parseBody(req, esperaSchema);
  if (!body.ok) return body.response;
  return Response.json({ esperaMin: await guardarEspera(session.organizationId, body.data.esperaMin) });
});
