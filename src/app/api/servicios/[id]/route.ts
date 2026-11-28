import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { ServicioError, updateServicio } from "@/server/agenda/servicios";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().optional(),
  description: z.string().nullish(),
  priceCents: z.number().optional(),
  durationMinutes: z.number().optional(),
  active: z.boolean().optional(),
  position: z.number().optional(),
});

/** Barbería — editar o desactivar un servicio (no se borran). */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra puede editar servicios");
  }
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  try {
    const servicio = await updateServicio(session.organizationId, id, body.data);
    return Response.json({ servicio });
  } catch (err) {
    if (err instanceof ServicioError) {
      const notFound = err.message === "Servicio no encontrado";
      return apiError(notFound ? 404 : 422, notFound ? "not_found" : "invalid_body", err.message);
    }
    throw err;
  }
});
