import { withPowerUser } from "@/lib/api";
import * as http from "@/server/http/agent-profile";

export const dynamic = "force-dynamic";

export const GET = withPowerUser(http.GET);
export const PUT = withPowerUser(http.PUT);
