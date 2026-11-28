import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { BarberoError, updateBarbero } from "@/server/agenda/barberos";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const intervalSchema = z.object({ start: z.string(), end: z.string() });

const patchSchema = z.object({
  name: z.string().optional(),
  description: z.string().nullish(),
  /** null ⇒ vuelve al horario del negocio. */
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).nullish(),
  active: z.boolean().optional(),
  position: z.number().optional(),
});

/** Barbería — editar o desactivar un barbero (no se borran). */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra puede editar barberos");
  }
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  try {
    const barbero = await updateBarbero(session.organizationId, id, body.data);
    return Response.json({ barbero });
  } catch (err) {
    if (err instanceof BarberoError) {
      const notFound = err.message === "Barbero no encontrado";
      return apiError(notFound ? 404 : 422, notFound ? "not_found" : "invalid_body", err.message);
    }
    throw err;
  }
});
