import { redirect } from "next/navigation";
import { canConfigure, esPowerUser } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";
import { agendaEnabled } from "@/server/agenda/flag";

export const dynamic = "force-dynamic";

/** Ajustes abre en la primera pantalla que esta persona sí puede ver. */
export default async function SettingsPage() {
  const role = (await getSessionOrNull())?.role;
  if (esPowerUser(role)) redirect("/settings/whatsapp");
  if (canConfigure(role)) redirect(agendaEnabled() ? "/settings/barberos" : "/settings/branding");
  redirect("/settings/appearance");
}
