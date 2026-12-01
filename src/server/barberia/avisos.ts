import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizeRecipient } from "@/lib/meta/client";
import { destinatarioMeta } from "@/lib/meta/destinatario";
import { getOrCreateConversation } from "@/server/inbox/ingest";
import { SendError } from "@/server/inbox/send";
import { getCredentialsByOrg } from "@/server/whatsapp/credentials";
import { countVariables, sendTemplate, TemplateError } from "@/server/whatsapp/templates";

/**
 * Barbería — lo común de los avisos automáticos (recordatorios y «Vuelve»):
 * cuándo se puede volver a intentar sin riesgo de mandarlo dos veces, y cómo
 * se le escribe a quien todavía no tiene conversación.
 */

export type ResultadoAviso = {
  estado: "enviado" | "omitido" | "fallido";
  detalle: string | null;
  /** Seguro que no salió y más tarde podría salir. */
  reintentar: boolean;
};

/** Meta pide ir más despacio: el mensaje no salió, y en un rato puede salir. */
const LIMITES_DE_META = new Set([4, 80007, 130429, 131056]);

export function enviado(detalle: string): ResultadoAviso {
  return { estado: "enviado", detalle, reintentar: false };
}

/** No se intentó; si la barbería lo resuelve a tiempo, sí sale. */
export function omitido(detalle: string): ResultadoAviso {
  return { estado: "omitido", detalle, reintentar: true };
}

/** Meta contestó que no, con su código: ese mensaje no salió. */
export function rechazadoPorMeta(err: unknown): boolean {
  return err instanceof SendError && err.code === "meta_error" && err.metaCode != null;
}

/**
 * Solo se reintenta lo que con seguridad no salió y puede cambiar. Si Meta no
 * contestó o algo falló después de mandarlo, quizá sí salió: no se repite.
 */
export function fallido(err: unknown): ResultadoAviso {
  return {
    estado: "fallido",
    detalle: err instanceof Error ? err.message : String(err),
    reintentar: sePuedeReintentar(err),
  };
}

function sePuedeReintentar(err: unknown): boolean {
  // `sendTemplate` los lanza antes de llamar a Meta.
  if (err instanceof TemplateError) return true;
  if (!(err instanceof SendError)) return false;
  if (err.code === "not_connected" || err.code === "reconnect_required") return true;
  return rechazadoPorMeta(err) && LIMITES_DE_META.has(err.metaCode ?? 0);
}

/**
 * Manda la plantilla. A quien no tiene conversación se le crea, pero solo si
 * ya está todo listo para mandarla: nunca deja un chat vacío por un ajuste.
 */
export async function mandarPlantilla(input: {
  organizationId: string;
  contactId: string | null;
  conversationId: string | null;
  plantillaId: string | null;
  variables: string[];
}): Promise<ResultadoAviso> {
  const { organizationId, contactId, plantillaId, variables } = input;
  if (!plantillaId) {
    return omitido(
      input.conversationId
        ? "Ventana de 24 h cerrada y sin plantilla elegida"
        : "El cliente no tiene conversación y falta elegir la plantilla"
    );
  }
  try {
    let conversationId = input.conversationId;
    if (!conversationId) {
      if (!contactId) return omitido("La cita no tiene cliente");
      const motivo = await porQueNoSePuede(organizationId, contactId, plantillaId, variables);
      if (motivo) return omitido(motivo);
      conversationId = (await getOrCreateConversation(organizationId, contactId)).id;
    }
    await sendTemplate({ organizationId, conversationId, templateId: plantillaId, variables });
    return enviado(input.conversationId ? "Plantilla (ventana cerrada)" : "Plantilla (primer mensaje)");
  } catch (err) {
    return fallido(err);
  }
}

async function porQueNoSePuede(
  organizationId: string,
  contactId: string,
  plantillaId: string,
  variables: string[]
): Promise<string | null> {
  const db = getDb();
  const [plantilla] = await db
    .select({ status: schema.template.status, body: schema.template.body })
    .from(schema.template)
    .where(scoped(schema.template.organizationId, organizationId, eq(schema.template.id, plantillaId)))
    .limit(1);
  if (!plantilla) return "La plantilla elegida ya no existe";
  if (plantilla.status !== "approved") return "Meta todavía no aprueba la plantilla elegida";
  const faltan = countVariables(plantilla.body) > variables.filter((v) => v.trim()).length;
  if (faltan) return "A la plantilla elegida le faltan valores";

  const credenciales = await getCredentialsByOrg(organizationId);
  if (!credenciales) return "No hay número de WhatsApp conectado";
  if (credenciales.status === "reconnect_required") return "Hay que reconectar el número de WhatsApp";

  const [contacto] = await db
    .select({
      channel: schema.contact.channel,
      phone: schema.contact.phone,
      waUserId: schema.contact.waUserId,
    })
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
    .limit(1);
  const destino =
    contacto?.channel === "whatsapp" &&
    destinatarioMeta(contacto.phone ? normalizeRecipient(contacto.phone) : null, contacto.waUserId);
  return destino ? null : "El cliente no tiene WhatsApp guardado";
}

/** El chat de WhatsApp más reciente del cliente, si tiene. */
export async function chatDeWhatsapp(
  organizationId: string,
  contactId: string
): Promise<string | null> {
  const [c] = await getDb()
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        and(
          eq(schema.conversation.contactId, contactId),
          eq(schema.conversation.channel, "whatsapp"),
          eq(schema.conversation.isTest, false)
        )
      )
    )
    .orderBy(desc(schema.conversation.lastMessageAt))
    .limit(1);
  return c?.id ?? null;
}
