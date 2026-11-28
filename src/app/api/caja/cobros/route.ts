import { apiError, parseBody, withAuth } from "@/lib/api";
import { cobroSchema } from "@/lib/caja";
import { cajaEnabled } from "@/server/caja/flag";
import { CajaError, crearCobro } from "@/server/caja/store";

export const dynamic = "force-dynamic";

/** Barbería — registrar un cobro (de una cita o venta suelta). Cualquiera del equipo. */
export const POST = withAuth(async (session, req: Request) => {
  if (!cajaEnabled()) return new Response(null, { status: 404 });
  const body = await parseBody(req, cobroSchema);
  if (!body.ok) return body.response;
  try {
    const cobro = await crearCobro(session.organizationId, body.data, session.userId);
    return Response.json({ cobro }, { status: 201 });
  } catch (err) {
    if (err instanceof CajaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
});
