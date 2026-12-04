import { apiError, parseBody, withAdmin, withPowerUser } from "@/lib/api";
import { esPowerUser } from "@/lib/auth/roles";
import { aCentavos, comisionSchema, mesSchema, puedeVerComision } from "@/lib/comision";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { reporteComision } from "@/server/comision/reporte";
import { guardarComision, leerVisibleAdmin } from "@/server/comision/store";

export const dynamic = "force-dynamic";

/**
 * Barbería (2026-12-03) — «Comisión por agendar».
 * El power user la ve siempre y cambia el monto y si el dueño la ve
 * (2026-12-04). El administrador la ve solo si se la encendieron; si no, 404.
 */
export const GET = withAdmin(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
  if (!puedeVerComision(session.role, await leerVisibleAdmin(session.organizationId))) {
    return apiError(404, "not_found", "No encontrado");
  }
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
  const { pesosPorCita, visibleAdmin } = body.data;
  const config = await guardarComision(session.organizationId, {
    ...(pesosPorCita !== undefined && { pesosPorCitaCents: aCentavos(pesosPorCita) }),
    ...(visibleAdmin !== undefined && { visibleAdmin }),
  });
  return Response.json(config);
});
