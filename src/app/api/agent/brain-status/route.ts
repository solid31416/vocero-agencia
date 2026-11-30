import { withAuth } from "@/lib/api";
import { esPowerUser } from "@/lib/auth/roles";
import { sinDetallesTecnicos, type BrainStatusDto } from "@/lib/brain-status";
import * as http from "@/server/http/agent-brain-status";

export const dynamic = "force-dynamic";

/** La Bandeja la usa todo el equipo; los detalles técnicos, solo el power user. */
export const GET = withAuth(async (session) => {
  const res = await http.GET(session);
  if (esPowerUser(session.role) || !res.ok) return res;
  return Response.json(sinDetallesTecnicos((await res.json()) as BrainStatusDto), {
    headers: { "cache-control": "no-store" },
  });
});
