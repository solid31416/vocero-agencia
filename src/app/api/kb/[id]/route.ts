import { withPowerUser } from "@/lib/api";
import * as http from "@/server/http/kb-entry";

export const dynamic = "force-dynamic";

export const PATCH = withPowerUser(http.PATCH);
export const DELETE = withPowerUser(http.DELETE);
