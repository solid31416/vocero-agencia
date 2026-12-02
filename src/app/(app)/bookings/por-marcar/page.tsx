import { notFound, redirect } from "next/navigation";
import { PorMarcarClient } from "@/components/bookings/por-marcar";
import { getSessionOrNull } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";
import { getSettings } from "@/server/agenda/settings";

export const dynamic = "force-dynamic";

/**
 * Barbería — Citas → «Por marcar»: las que ya pasaron su hora y nadie marcó
 * si el cliente asistió (ver `@/lib/por-marcar`).
 */
export default async function PorMarcarPage() {
  if (!agendaEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const settings = await getSettings(session.organizationId);
  return <PorMarcarClient timezone={settings.timezone} />;
}
