import { soloPowerUser } from "@/lib/auth/paginas";
import { WhatsappWizard } from "@/components/settings/whatsapp-wizard";

export const dynamic = "force-dynamic";

export default async function WhatsappSettingsPage() {
  await soloPowerUser();
  return <WhatsappWizard />;
}
