import { notFound, redirect } from "next/navigation";
import { LocalClient } from "@/components/settings/local-client";
import { canConfigure } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";
import { leerDatosLocal } from "@/server/barberia/local";

export const dynamic = "force-dynamic";

export default async function LocalSettingsPage() {
  if (!agendaEnabled()) notFound();
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  return (
    <LocalClient
      inicial={await leerDatosLocal(session.organizationId)}
      puedeEditar={canConfigure(session.role)}
    />
  );
}
