import { withPowerUser } from "@/lib/api";
import * as http from "@/server/http/kb";

export const dynamic = "force-dynamic";

export const GET = withPowerUser(http.GET);
export const POST = withPowerUser(http.POST);
