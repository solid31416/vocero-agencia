import { notFound, redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { canConfigure } from "@/lib/auth/roles";
import { agendaEnabled } from "@/server/agenda/flag";
import { businessTimezone } from "@/server/analytics/period";
import { mesActual } from "@/server/comision/reporte";
import { Comision } from "@/components/results/comision";

export const dynamic = "force-dynamic";

/** Barbería (2026-12-03) — Resultados → Comisión por agendar (administrador y power user). */
export default async function ComisionPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!agendaEnabled() || !canConfigure(session.role)) notFound();
  const timezone = await businessTimezone(session.organizationId);
  return <Comision mesInicial={mesActual(new Date(), timezone)} />;
}
