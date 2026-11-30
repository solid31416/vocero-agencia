import { withPowerUser } from "@/lib/api";
import * as http from "@/server/http/settings-ai";

export const dynamic = "force-dynamic";

export const GET = withPowerUser(http.GET);
export const PUT = withPowerUser(http.PUT);
export const DELETE = withPowerUser(http.DELETE);
