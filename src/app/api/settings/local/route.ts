import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { datosLocalSchema } from "@/lib/datos-local";
import { agendaEnabled } from "@/server/agenda/flag";
import { guardarDatosLocal, leerDatosLocal } from "@/server/barberia/local";

export const dynamic = "force-dynamic";

/** Barbería — los datos del local que el agente usa para contestar. */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return new Response(null, { status: 404 });
  return Response.json({ datos: await leerDatosLocal(session.organizationId) });
});

export const PUT = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return new Response(null, { status: 404 });
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra cambia los datos del local");
  }
  const body = await parseBody(req, datosLocalSchema);
  if (!body.ok) return body.response;
  return Response.json({ datos: await guardarDatosLocal(session.organizationId, body.data) });
});
