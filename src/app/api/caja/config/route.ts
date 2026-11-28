import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { configSchema } from "@/lib/caja";
import { cajaEnabled } from "@/server/caja/flag";
import { guardarConfig } from "@/server/caja/store";

export const dynamic = "force-dynamic";

/** Barbería — las comisiones: el porcentaje general, el de cada barbero y las propinas. */
export const PUT = withAuth(async (session, req: Request) => {
  if (!cajaEnabled()) return new Response(null, { status: 404 });
  if (!canConfigure(session.role)) return apiError(403, "forbidden", "Solo quien administra cambia las comisiones");
  const body = await parseBody(req, configSchema);
  if (!body.ok) return body.response;
  return Response.json({ config: await guardarConfig(session.organizationId, configSchema.parse(body.data)) });
});
