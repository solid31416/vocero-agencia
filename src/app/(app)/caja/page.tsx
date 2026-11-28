import { notFound, redirect } from "next/navigation";
import { CajaClient } from "@/components/caja/caja-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { todayInTz } from "@/lib/time/slots";
import { businessTimezone } from "@/server/analytics/period";
import { cajaEnabled } from "@/server/caja/flag";

export const dynamic = "force-dynamic";

/** Barbería — Caja y comisiones (bandera CAJA). «Hoy» en la zona del negocio. */
export default async function CajaPage() {
  if (!cajaEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const timezone = await businessTimezone(session.organizationId);
  return <CajaClient hoy={todayInTz(new Date(), timezone)} timezone={timezone} />;
}
