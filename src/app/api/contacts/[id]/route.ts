import { apiError, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { eliminarContacto } from "@/server/contacts-eliminar";
import * as http from "@/server/http/contact";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export const GET = withAuth(http.GET);
export const PATCH = withAuth(http.PATCH);

const FECHA_DE_CITA = new Intl.DateTimeFormat("es-MX", { dateStyle: "long" });

/** Barbería — «Eliminar cliente» (ver `src/server/contacts-eliminar.ts`). */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra el negocio puede eliminar clientes");
  }
  const { id } = await ctx.params;
  const resultado = await eliminarContacto(session.organizationId, id);
  if (!resultado.ok) {
    if (resultado.motivo === "tiene_conversacion") {
      return apiError(
        409,
        "tiene_conversacion",
        "Este cliente tiene conversación: elimínalo desde la Bandeja, con la casilla «Borrar también el contacto y su lead»."
      );
    }
    if (resultado.motivo === "cita_pendiente") {
      return apiError(
        409,
        "cita_pendiente",
        `Tiene una cita agendada para el ${FECHA_DE_CITA.format(resultado.cuando)}. Cancélala en Citas antes de eliminar.`
      );
    }
    return apiError(404, "not_found", "Cliente no encontrado");
  }
  // Irreversible: que quede quién y cuándo. Solo ids.
  console.info(`[clientes] ${session.userId} eliminó ${id} en ${session.organizationId}`);
  return Response.json({ ok: true });
});
