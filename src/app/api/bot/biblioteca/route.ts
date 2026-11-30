import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { apiError, parseBody } from "@/lib/api";
import { FORMATOS_EJEMPLO, MAX_GIRO } from "@/lib/biblioteca";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { enviarEjemplo } from "@/server/biblioteca/agente";
import { bibliotecaEnabled } from "@/server/biblioteca/flag";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  conversationId: z.string().min(1),
  giro: z.string().trim().min(1).max(MAX_GIRO),
  formato: z.enum(FORMATOS_EJEMPLO).default("imagen"),
  /** El cliente pidió que se lo manden otra vez. */
  reenviar: z.boolean().default(false),
});

/**
 * Módulo de la agencia — el cerebro manda el ejemplo de un giro.
 *
 * 404 vacío sin la bandera `BIBLIOTECA`. 409 tipados: ai_paused ·
 * herramienta_apagada · sin_ejemplo · ya_enviado · limite · archivo_perdido ·
 * los del envío (window_closed, not_connected…).
 */
export async function POST(req: Request) {
  if (!bibliotecaEnabled()) return new Response(null, { status: 404 });
  const denied = requireBotKey(req);
  if (denied) return denied;

  const organizationId = await resolveInstanceOrg();
  if (!organizationId) return apiError(409, "no_org", "La instancia aún no tiene organización");

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  // Mismo gate que los mensajes: el agente jamás habla en una conversación
  // que tomó una persona.
  const [conv] = await getDb()
    .select({
      aiEnabled: schema.conversation.aiEnabled,
      handoffAt: schema.conversation.handoffAt,
      isTest: schema.conversation.isTest,
    })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.id, body.data.conversationId)
      )
    )
    .limit(1);
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  if (!conv.aiEnabled || conv.handoffAt) {
    return apiError(409, "ai_paused", "La IA está en pausa en esta conversación");
  }

  const r = await enviarEjemplo({ ...body.data, organizationId, esPrueba: conv.isTest });
  if (!r.ok) return apiError(r.status, r.codigo, r.detalle);
  const { messageId, titulo, giro, general } = r;
  return Response.json({ messageId, titulo, giro, general, status: "sent" });
}
