import { notFound } from "next/navigation";
import { BarberosClient } from "@/components/settings/barberos-client";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

export default function BarberosSettingsPage() {
  // Los barberos son agendas: sin la bandera AGENDA no existen.
  if (!agendaEnabled()) notFound();
  return <BarberosClient />;
}
