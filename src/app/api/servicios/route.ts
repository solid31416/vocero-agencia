import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  ServicioError,
  createServicio,
  listServicios,
} from "@/server/agenda/servicios";

export const dynamic = "force-dynamic";

/** Barbería — el catálogo de servicios y dar de alta uno. */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  return Response.json({ servicios: await listServicios(session.organizationId) });
});

const servicioSchema = z.object({
  name: z.string().optional(),
  description: z.string().nullish(),
  priceCents: z.number().optional(),
  durationMinutes: z.number().optional(),
  active: z.boolean().optional(),
  position: z.number().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra puede dar de alta servicios");
  }
  const body = await parseBody(req, servicioSchema);
  if (!body.ok) return body.response;
  try {
    const servicio = await createServicio(session.organizationId, body.data);
    return Response.json({ servicio }, { status: 201 });
  } catch (err) {
    if (err instanceof ServicioError) return apiError(422, "invalid_body", err.message);
    throw err;
  }
});
