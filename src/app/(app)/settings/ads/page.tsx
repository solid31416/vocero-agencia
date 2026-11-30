import { soloPowerUser } from "@/lib/auth/paginas";
import { notFound } from "next/navigation";
import { AdsClient } from "@/components/settings/ads-client";
import { atribucionEnabled } from "@/server/attribution/flag";

export const dynamic = "force-dynamic";

export default async function AdsSettingsPage() {
  await soloPowerUser();
  // Sin la bandera esta pantalla no existe en esta instancia.
  if (!atribucionEnabled()) notFound();
  return <AdsClient />;
}
