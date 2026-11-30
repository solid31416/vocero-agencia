import { apiError, withAuth } from "@/lib/api";
import { esPowerUser } from "@/lib/auth/roles";
import type { SessionContext } from "@/lib/auth/session";
import { apiV1DisabledResponse, apiV1Enabled } from "./flag";

/**
 * 069 — Puerta de Ajustes → API (llaves y apps conectadas), con sesión del
 * navegador: 404 con la API apagada y 403 para quien no es power user. Crear una
 * llave es darle a un tercero acceso al negocio, así que solo lo hace él.
 */
export function withApiSettingsAuth<Args extends unknown[]>(
  handler: (session: SessionContext, ...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return withAuth(async (session, ...args: Args) => {
    if (!apiV1Enabled()) return apiV1DisabledResponse();
    if (!esPowerUser(session.role)) {
      return apiError(403, "forbidden", "Las llaves de la API las maneja quien te da soporte");
    }
    return handler(session, ...args);
  });
}
