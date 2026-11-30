import { soloAdministracion } from "@/lib/auth/paginas";
import { TeamClient } from "@/components/settings/team-client";

export const dynamic = "force-dynamic";

export default async function TeamSettingsPage() {
  await soloAdministracion();
  return <TeamClient />;
}
