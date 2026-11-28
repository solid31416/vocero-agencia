import { notFound } from "next/navigation";
import { ServiciosClient } from "@/components/settings/servicios-client";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

export default function ServiciosSettingsPage() {
  if (!agendaEnabled()) notFound();
  return <ServiciosClient />;
}
