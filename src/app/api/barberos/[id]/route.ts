import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  BarberoError,
  citasPorVenirDeBarbero,
  listBarberos,
  updateBarbero,
} from "@/server/agenda/barberos";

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
  /** Ya vio que tiene citas por venir y lo desactiva igual. */
  aunqueTengaCitas: z.boolean().optional(),
});

/**
 * Barbería — editar o desactivar un barbero (no se borran). Desactivar a quien
 * tiene citas por venir pide confirmarlo (409 `has_bookings`): se quedan como están.
 */
export const PATCH = withAuth(async (session, req: Request, ctx: Params) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra puede editar barberos");
  }
  const { id } = await ctx.params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const { aunqueTengaCitas, ...cambios } = body.data;
  if (cambios.active === false && !aunqueTengaCitas) {
    const actual = (await listBarberos(session.organizationId)).find((b) => b.id === id);
    const citas = actual?.active ? await citasPorVenirDeBarbero(session.organizationId, id) : 0;
    if (actual && citas > 0) {
      return apiError(
        409,
        "has_bookings",
        `${actual.name} tiene ${citas === 1 ? "1 cita" : `${citas} citas`} por venir. Si lo desactivas, no se cancelan ni cambian solas: hay que pasarlas a otro barbero desde Citas. Tampoco se le podrá agendar nada nuevo.`
      );
    }
  }
  try {
    const barbero = await updateBarbero(session.organizationId, id, cambios);
    return Response.json({ barbero });
  } catch (err) {
    if (err instanceof BarberoError) {
      const notFound = err.message === "Barbero no encontrado";
      return apiError(notFound ? 404 : 422, notFound ? "not_found" : "invalid_body", err.message);
    }
    throw err;
  }
});
