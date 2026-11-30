import { soloPowerUser } from "@/lib/auth/paginas";
import { LabClient } from "@/components/lab/lab-client";

export const dynamic = "force-dynamic";

export default async function LabPage() {
  await soloPowerUser();
  return <LabClient />;
}
