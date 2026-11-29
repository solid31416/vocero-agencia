import { apiError, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { reiniciarDemo } from "@/server/demo/control";
import { demoEnabled } from "@/server/demo/flag";

export const dynamic = "force-dynamic";

/** Barbería — DEMO: borra todo y vuelve a sembrar la barbería de ejemplo. */
export const POST = withAuth(async (session) => {
  if (!demoEnabled()) return new Response(null, { status: 404 });
  if (!canConfigure(session.role)) return apiError(403, "forbidden", "Solo quien administra puede reiniciar la demo");
  const en = await reiniciarDemo(session.organizationId);
  return Response.json({ ok: true, reiniciadoEn: en.toISOString() });
});
