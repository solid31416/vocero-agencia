import { soloAdministracion } from "@/lib/auth/paginas";
import { notFound } from "next/navigation";
import { AgendaClient } from "@/components/settings/agenda-client";
import { RecordatoriosCard } from "@/components/settings/recordatorios-card";
import { ReservasCard } from "@/components/settings/reservas-card";
import { VuelveCard } from "@/components/settings/vuelve-card";
import { agendaEnabled } from "@/server/agenda/flag";
import { recordatoriosEnabled } from "@/server/recordatorios/flag";
import { vuelveEnabled } from "@/server/vuelve/flag";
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
      {/* Módulo de la agencia: recordatorios de cita (RECORDATORIOS_CITAS). */}
      {recordatoriosEnabled() && <RecordatoriosCard />}
      {/* Barbería: «Vuelve por tu corte» (VUELVE_POR_TU_CORTE). */}
      {vuelveEnabled() && <VuelveCard />}
    </div>
  );
}
