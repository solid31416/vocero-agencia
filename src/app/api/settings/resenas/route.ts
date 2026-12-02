import { and, eq } from "drizzle-orm";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { configSchema, MAX_VARIABLES } from "@/lib/resenas";
import { countVariables } from "@/server/whatsapp/templates";
import { resenasEnabled } from "@/server/resenas/flag";
import { guardarConfig, leerConfig, resumen, ultimosEnvios } from "@/server/resenas/store";

export const dynamic = "force-dynamic";

async function plantillasAprobadas(organizationId: string) {
  const filas = await getDb()
    .select()
    .from(schema.template)
    .where(scoped(schema.template.organizationId, organizationId, eq(schema.template.status, "approved")));
  return filas.map((t) => ({
    id: t.id,
    name: t.name,
    language: t.language,
    body: t.body,
    variables: countVariables(t.body),
  }));
}

/** Barbería — «Califícanos»: ajustes, plantillas, resumen y bitácora. */
export const GET = withAuth(async (session) => {
  if (!resenasEnabled()) return new Response(null, { status: 404 });
  const org = session.organizationId;
  return Response.json({
    config: await leerConfig(org),
    plantillas: await plantillasAprobadas(org),
    envios: await ultimosEnvios(org),
    resumen: await resumen(org),
    puedeEditar: canConfigure(session.role),
  });
});

export const PUT = withAuth(async (session, req: Request) => {
  if (!resenasEnabled()) return new Response(null, { status: 404 });
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra cambia «Califícanos»");
  }
  const body = await parseBody(req, configSchema);
  if (!body.ok) return body.response;
  const c = configSchema.parse(body.data);
  if (c.plantillaId) {
    const [t] = await getDb()
      .select({ body: schema.template.body })
      .from(schema.template)
      .where(
        scoped(
          schema.template.organizationId,
          session.organizationId,
          and(eq(schema.template.id, c.plantillaId), eq(schema.template.status, "approved"))
        )
      )
      .limit(1);
    if (!t) return apiError(422, "plantilla_invalida", "Elige una plantilla aprobada por Meta");
    const n = countVariables(t.body);
    if (n > MAX_VARIABLES) {
      return apiError(422, "plantilla_invalida", `La plantilla puede usar hasta ${MAX_VARIABLES} variables`);
    }
    // Una variable por cada {{n}}: las que falten van con el nombre, las de más se quitan.
    c.variables = Array.from({ length: n }, (_, i) => c.variables[i] ?? "{nombre}");
  }
  return Response.json({ config: await guardarConfig(session.organizationId, c) });
});
