import { ContactsClient } from "@/components/contacts/contacts-client";
import { frecuentesEnabled } from "@/server/frecuentes/flag";

export const dynamic = "force-dynamic";

export default function ContactsPage() {
  return <ContactsClient frecuentes={frecuentesEnabled()} />;
}
