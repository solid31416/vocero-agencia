import { soloPowerUser } from "@/lib/auth/paginas";
import { AgentClient } from "@/components/agent/agent-client";

export const dynamic = "force-dynamic";

export default async function AgentPage() {
  await soloPowerUser();
  return <AgentClient />;
}
