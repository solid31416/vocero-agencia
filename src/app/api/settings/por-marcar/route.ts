import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { ajustesPorMarcarSchema } from "@/lib/por-marcar";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { guardarEspera, guardarMarcarSola, leerEspera, leerMarcarSola } from "@/server/por-marcar/store";

export const dynamic = "force-dynamic";

/** Barbería — el tiempo de espera de Citas → «Por marcar». */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  return Response.json({
    esperaMin: await leerEspera(session.organizationId),
    marcarSola: await leerMarcarSola(session.organizationId),
    puedeEditar: canConfigure(session.role),
  });
});

export const PUT = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra cambia «Por marcar»");
  }
  const body = await parseBody(req, ajustesPorMarcarSchema);
  if (!body.ok) return body.response;
  const org = session.organizationId;
  if (body.data.esperaMin !== undefined) await guardarEspera(org, body.data.esperaMin);
  if (body.data.marcarSola !== undefined) await guardarMarcarSola(org, body.data.marcarSola);
  return Response.json({ esperaMin: await leerEspera(org), marcarSola: await leerMarcarSola(org) });
});
