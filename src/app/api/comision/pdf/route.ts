import { apiError, withAdmin } from "@/lib/api";
import { mesSchema, puedeVerComision } from "@/lib/comision";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { pdfComision } from "@/server/comision/pdf";
import { reporteComision } from "@/server/comision/reporte";
import { leerVisibleAdmin } from "@/server/comision/store";

export const dynamic = "force-dynamic";

/**
 * Barbería (2026-12-03) — el reporte de «Comisión por agendar» en PDF.
 * El power user siempre; el administrador, solo si se la encendieron.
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
  const bytes = pdfComision(reporte);
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="comision-${reporte.mes}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
});
