import { notFound } from "next/navigation";
import { AgendaClient } from "@/components/settings/agenda-client";
import { RecordatoriosCard } from "@/components/settings/recordatorios-card";
import { VuelveCard } from "@/components/settings/vuelve-card";
import { agendaEnabled } from "@/server/agenda/flag";
import { recordatoriosEnabled } from "@/server/recordatorios/flag";
import { vuelveEnabled } from "@/server/vuelve/flag";

export const dynamic = "force-dynamic";

export default function AgendaSettingsPage() {
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!agendaEnabled()) notFound();
  return (
    <div className="space-y-4">
      <AgendaClient />
      {/* Módulo de la agencia: recordatorios de cita (RECORDATORIOS_CITAS). */}
      {recordatoriosEnabled() && <RecordatoriosCard />}
      {/* Barbería: «Vuelve por tu corte» (VUELVE_POR_TU_CORTE). */}
      {vuelveEnabled() && <VuelveCard />}
    </div>
  );
}
