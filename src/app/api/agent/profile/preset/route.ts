import { withPowerUser } from "@/lib/api";
import * as http from "@/server/http/agent-preset";

export const dynamic = "force-dynamic";

export const POST = withPowerUser(http.POST);
