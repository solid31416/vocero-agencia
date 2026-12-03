import { apiError, withAdmin } from "@/lib/api";
import { mesSchema } from "@/lib/comision";
import { agendaDisabledResponse, agendaEnabled } from "@/server/agenda/flag";
import { pdfComision } from "@/server/comision/pdf";
import { reporteComision } from "@/server/comision/reporte";

export const dynamic = "force-dynamic";

/** Barbería (2026-12-03) — el reporte de «Comisión por agendar» en PDF (admin y power user). */
export const GET = withAdmin(async (session, req: Request) => {
  if (!agendaEnabled()) return agendaDisabledResponse();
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
