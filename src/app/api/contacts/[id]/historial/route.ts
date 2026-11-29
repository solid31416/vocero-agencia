import { withAuth } from "@/lib/api";
import { frecuentesEnabled } from "@/server/frecuentes/flag";
import { historialCliente } from "@/server/frecuentes/servicio";

export const dynamic = "force-dynamic";

/** Barbería — la ficha de visitas de un cliente (para el panel de la Bandeja). */
export const GET = withAuth(async (session, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  if (!frecuentesEnabled()) return new Response(null, { status: 404 });
  const { id } = await ctx.params;
  return Response.json(await historialCliente(session.organizationId, id));
});
