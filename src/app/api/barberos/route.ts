import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import {
  BarberoError,
  createBarbero,
  listBarberos,
} from "@/server/agenda/barberos";

export const dynamic = "force-dynamic";

/** Barbería — los barberos (todos, activos e inactivos) y dar de alta uno. */
export const GET = withAuth(async (session) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  return Response.json({ barberos: await listBarberos(session.organizationId) });
});

const intervalSchema = z.object({ start: z.string(), end: z.string() });

const barberoSchema = z.object({
  name: z.string().optional(),
  description: z.string().nullish(),
  weeklyHours: z.record(z.string(), z.array(intervalSchema)).nullish(),
  active: z.boolean().optional(),
  position: z.number().optional(),
});

export const POST = withAuth(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra puede dar de alta barberos");
  }
  const body = await parseBody(req, barberoSchema);
  if (!body.ok) return body.response;
  try {
    const barbero = await createBarbero(session.organizationId, body.data);
    return Response.json({ barbero }, { status: 201 });
  } catch (err) {
    if (err instanceof BarberoError) return apiError(422, "invalid_body", err.message);
    throw err;
  }
});
