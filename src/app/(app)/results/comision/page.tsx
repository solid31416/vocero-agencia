import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { puedeVerComision } from "@/lib/comision";
import { agendaEnabled } from "@/server/agenda/flag";
import { businessTimezone } from "@/server/analytics/period";
import { mesActual } from "@/server/comision/reporte";
import { leerVisibleAdmin } from "@/server/comision/store";
import { Comision } from "@/components/results/comision";

export const dynamic = "force-dynamic";

/**
 * Barbería (2026-12-03) — Resultados → Comisión por agendar.
 * El power user siempre; el administrador, solo si se la encendieron (2026-12-04).
 */
export default async function ComisionPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!agendaEnabled()) notFound();
  if (!puedeVerComision(session.role, await leerVisibleAdmin(session.organizationId))) notFound();
  const timezone = await businessTimezone(session.organizationId);
  return <Comision mesInicial={mesActual(new Date(), timezone)} />;
}
