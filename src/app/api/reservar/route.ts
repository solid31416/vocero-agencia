import { apiError, parseBody } from "@/lib/api";
import { reservaSchema } from "@/lib/reservas";
import { reservasEnabled } from "@/server/reservas/flag";
import { frenado, infoPublica, organizacion, ReservaError, reservar } from "@/server/reservas/servicio";

export const dynamic = "force-dynamic";

/**
 * Barbería — Reservas en línea (PÚBLICO, sin sesión). GET: la barbería, sus
 * servicios y barberos. POST: apartar una hora. Apagado (`RESERVAS_EN_LINEA`)
 * o sin barbería instalada: 404.
 */
export async function GET() {
  if (!reservasEnabled()) return new Response(null, { status: 404 });
  const org = await organizacion();
  if (!org) return new Response(null, { status: 404 });
  return Response.json(await infoPublica(org));
}

export async function POST(req: Request) {
  if (!reservasEnabled()) return new Response(null, { status: 404 });
  const org = await organizacion();
  if (!org) return new Response(null, { status: 404 });
  const body = await parseBody(req, reservaSchema);
  if (!body.ok) return body.response;
  // Un bot llena la trampa; se le contesta como si nada (no aprende a esquivarla).
  if (body.data.sitio) return Response.json({ ok: true }, { status: 201 });
  if (frenado(req)) {
    return apiError(429, "frenado", "Demasiadas reservas seguidas. Espera unos minutos o escríbenos por WhatsApp.");
  }
  try {
    return Response.json({ cita: await reservar(org, body.data) }, { status: 201 });
  } catch (err) {
    if (err instanceof ReservaError) return apiError(err.status, err.code, err.message);
    throw err;
  }
}
