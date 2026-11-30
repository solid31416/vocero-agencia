import { soloPowerUser } from "@/lib/auth/paginas";
import { TemplatesClient } from "@/components/settings/templates-client";

export const dynamic = "force-dynamic";

export default async function TemplatesSettingsPage() {
  await soloPowerUser();
  return <TemplatesClient />;
}
