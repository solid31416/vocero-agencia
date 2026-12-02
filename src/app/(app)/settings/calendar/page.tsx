import { soloAdministracion } from "@/lib/auth/paginas";
import { notFound } from "next/navigation";
import { AgendaClient } from "@/components/settings/agenda-client";
import { ReservasCard } from "@/components/settings/reservas-card";
import { agendaEnabled } from "@/server/agenda/flag";
import { reservasEnabled } from "@/server/reservas/flag";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AgendaSettingsPage() {
  await soloAdministracion();
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!agendaEnabled()) notFound();
  return (
    <div className="space-y-4">
      <AgendaClient />
      {/* Barbería: el link de la página pública de reservas (RESERVAS_EN_LINEA). */}
      {reservasEnabled() && <ReservasCard url={`${getEnv().APP_BASE_URL.replace(/\/$/, "")}/reservar`} />}
      {/* Los recordatorios y «Vuelve por tu corte» están en Ajustes → Plantillas → Avisos automáticos. */}
    </div>
  );
}
