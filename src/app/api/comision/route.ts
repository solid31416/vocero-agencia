import { apiError, parseBody, withAdmin, withPowerUser } from "@/lib/api";
import { esPowerUser } from "@/lib/auth/roles";
import { aCentavos, comisionSchema, mesSchema } from "@/lib/comision";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { reporteComision } from "@/server/comision/reporte";
import { guardarComision } from "@/server/comision/store";

export const dynamic = "force-dynamic";

/**
 * Barbería (2026-12-03) — «Comisión por agendar».
 * Lo ven el administrador y el power user; el monto solo lo cambia el power user.
 */
export const GET = withAdmin(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const mes = new URL(req.url).searchParams.get("mes");
  if (mes !== null && !mesSchema.safeParse(mes).success) {
    return apiError(422, "invalid_month", "El mes va como AAAA-MM");
  }
  const reporte = await reporteComision(session.organizationId, mes);
  return Response.json({ ...reporte, puedeEditar: esPowerUser(session.role) });
});

export const PUT = withPowerUser(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  const body = await parseBody(req, comisionSchema);
  if (!body.ok) return body.response;
  const cents = await guardarComision(session.organizationId, aCentavos(body.data.pesosPorCita));
  return Response.json({ pesosPorCitaCents: cents });
});
