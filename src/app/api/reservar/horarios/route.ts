import { reservasEnabled } from "@/server/reservas/flag";
import { horariosPublicos, organizacion } from "@/server/reservas/servicio";

export const dynamic = "force-dynamic";

/** Barbería — las horas libres (PÚBLICO). `?barberoId=` para las de uno solo. */
export async function GET(req: Request) {
  if (!reservasEnabled()) return new Response(null, { status: 404 });
  const org = await organizacion();
  if (!org) return new Response(null, { status: 404 });
  const barberoId = new URL(req.url).searchParams.get("barberoId")?.trim() || null;
  return Response.json({ horarios: await horariosPublicos(org, barberoId) });
}
