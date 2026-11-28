import { apiError, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { cajaEnabled } from "@/server/caja/flag";
import { borrarCobro } from "@/server/caja/store";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Barbería — deshacer un cobro equivocado. Solo quien administra. */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!cajaEnabled()) return new Response(null, { status: 404 });
  if (!canConfigure(session.role)) return apiError(403, "forbidden", "Solo quien administra borra cobros");
  const { id } = await ctx.params;
  if (!(await borrarCobro(session.organizationId, id))) return apiError(404, "not_found", "Cobro no encontrado");
  return Response.json({ ok: true });
});
