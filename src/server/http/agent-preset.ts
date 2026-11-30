import { conSesion } from "@/server/http/compartido";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { camposDelRol, ROLES, type ClaveRol } from "@/lib/agent-roles";


const bodySchema = z.object({
  role: z.enum(Object.keys(ROLES) as [ClaveRol, ...ClaveRol[]]),
  /**
   * Barbería — el asistente de arranque lo manda en `true`: carga el rol solo
   * si el perfil no tiene instrucciones ni reglas propias. Se decide en el
   * mismo UPDATE, así que una pantalla vieja no pisa lo que alguien escribió.
   */
  soloSiVacio: z.boolean().optional(),
});

/**
 * 034 — Carga un rol como un bloque: rol, instrucciones, reglas de escalado y
 * herramientas. REEMPLAZA las instrucciones y las reglas de escalado (la
 * pantalla lo confirma antes), salvo con `soloSiVacio`. Las personas del Laboratorio salen del rol.
 */
export const POST = conSesion(async (session, req: Request) => {
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra puede cargar un rol");
  }
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const campos = camposDelRol(body.data.role);
  const { instructions, escalationRules } = schema.agentProfile;
  const vacio = sql`coalesce(btrim(${instructions}), '') = '' and coalesce(btrim(${escalationRules}), '') = ''`;

  const updated = await getDb()
    .update(schema.agentProfile)
    .set({ ...campos, updatedAt: new Date() })
    .where(
      body.data.soloSiVacio
        ? scoped(schema.agentProfile.organizationId, session.organizationId, vacio)
        : scoped(schema.agentProfile.organizationId, session.organizationId)
    )
    .returning();
  if (!updated[0]) {
    return body.data.soloSiVacio
      ? apiError(409, "ya_configurado", "El agente ya tiene instrucciones propias: no se cambió nada. Revísalas en Agente.")
      : apiError(404, "not_found", "Perfil no encontrado");
  }
  return Response.json({ ok: true, role: campos.role });
});
