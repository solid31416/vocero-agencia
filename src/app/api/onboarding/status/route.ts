import { withPowerUser } from "@/lib/api";
import * as http from "@/server/http/onboarding-status";

export const dynamic = "force-dynamic";

export const GET = withPowerUser(http.GET);
