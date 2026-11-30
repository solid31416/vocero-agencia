import { withAdmin, withAuth } from "@/lib/api";
import * as http from "@/server/http/calendar-settings";

export const dynamic = "force-dynamic";

export const GET = withAuth(http.GET);
export const PUT = withAdmin(http.PUT);
