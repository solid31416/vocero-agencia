import { z } from "zod";

/**
 * 066 — El evento de sesión del Embedded Signup (`window.postMessage` desde
 * facebook.com) y las opciones de `FB.login`. Lo lee el navegador; vive en
 * `lib/` porque lo importan la tarjeta y las pruebas.
 *
 * Puerto de la spec 104 del fork de un cliente. 082: también la coexistencia
 * (el número que vive en la app WhatsApp Business), como la 218 de Cloud.
 * TrevinoAI — además entiende el cierre de v5 (`messaging_account_ids` e
 * `is_on_biz_app`), que es con el que se lanza «Conectar mi WhatsApp Business».
 */

const ORIGENES = new Set([
  "https://www.facebook.com",
  "https://web.facebook.com",
  "https://business.facebook.com",
]);

const id = z.string().regex(/^\d{1,32}$/);

const eventoSchema = z.object({
  type: z.literal("WA_EMBEDDED_SIGNUP"),
  event: z.string(),
  data: z
    .looseObject({
      waba_id: id.optional(),
      // v5: la «messaging account» reemplaza a `waba_id` (es la WABA).
      messaging_account_ids: z.array(id).optional(),
      is_on_biz_app: z.boolean().optional(),
      phone_number_id: id.optional(),
      error_message: z.string().optional(),
    })
    .optional(),
});

export type EventoDeAlta =
  | { kind: "cancel" }
  | { kind: "error"; message: string | null }
  /**
   * 082 — Coexistencia. Meta documenta este cierre solo con la cuenta, y a
   * veces llega sin nada: lo que falte lo resuelve el servidor.
   */
  | { kind: "coexistence"; wabaId: string | null; phoneNumberId: string | null }
  | { kind: "finish"; wabaId: string; phoneNumberId: string | null };

export function leerEventoDeAlta(origin: string, raw: unknown): EventoDeAlta | null {
  if (!ORIGENES.has(origin)) return null;
  let valor: unknown = raw;
  if (typeof raw === "string") {
    try {
      valor = JSON.parse(raw);
    } catch {
      return null; // los iframes de Facebook mandan otros mensajes
    }
  }
  const parsed = eventoSchema.safeParse(valor);
  if (!parsed.success) return null;
  const { event, data } = parsed.data;
  if (event === "CANCEL") return { kind: "cancel" };
  if (event === "ERROR") return { kind: "error", message: data?.error_message ?? null };
  // v3/v4 mandan `waba_id`; v5 manda `messaging_account_ids`.
  const wabaId = data?.waba_id ?? data?.messaging_account_ids?.[0] ?? null;
  // v5 puede cerrar la app del teléfono con un FINISH y `is_on_biz_app`.
  if (event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" || (event === "FINISH" && data?.is_on_biz_app)) {
    return { kind: "coexistence", wabaId, phoneNumberId: data?.phone_number_id ?? null };
  }
  if ((event === "FINISH" || event === "FINISH_ONLY_WABA") && wabaId) {
    return { kind: "finish", wabaId, phoneNumberId: data?.phone_number_id ?? null };
  }
  return null;
}

/**
 * Las opciones de `FB.login`: `config_id` en lugar de `scope`, el `code`
 * para canjearlo en el servidor y los `extras` de v4 (los que lanza la app
 * de referencia oficial de Meta).
 *
 * TrevinoAI — dos variantes, una por botón:
 * - «Conectar mi WhatsApp Business» (`coexistencia`): v5 (20-oct-2026), donde
 *   conectar la app del teléfono viene encendido por defecto. Es la que Meta
 *   indicó para el 826 y la que funcionó; avisa con `messaging_account_ids`.
 * - «Conectar un número solo para la API»: v4 sin `featureType`, el flujo de
 *   número nuevo de siempre.
 * El 082 oficial usa v4 con `featureType: "whatsapp_business_app_onboarding"`
 * (y `sessionInfoVersion: "3"`, sin el cual Meta lo ignora) en un solo botón.
 */
export function opcionesDeLogin(configId: string, opts: { coexistencia?: boolean } = {}) {
  return {
    config_id: configId,
    response_type: "code",
    override_default_response_type: true,
    extras: opts.coexistencia
      ? { setup: {}, version: "v5" }
      : { setup: {}, sessionInfoVersion: "3", version: "v4" },
  };
}

/**
 * Las de `FB.init`. `fedCM: false` es obligatorio: con FedCM (encendido por
 * configuración remota del SDK) `FB.login` solo manda `scope` y descarta
 * `config_id`, `response_type` y `extras`, y el `code` nunca llega.
 */
export function opcionesDeInit(appId: string, version: string) {
  return { appId, version, xfbml: false, cookie: false, fedCM: false };
}
