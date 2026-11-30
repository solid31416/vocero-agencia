import { z } from "zod";
import { parseBody, withAdmin } from "@/lib/api";
import { borrarCuenta, cambiarTipo } from "@/server/barberia/cuentas";
import { respuestaDeCuenta } from "@/server/barberia/cuentas-http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

// Nunca `owner`: el power user es solo la primera cuenta.
const tipoSchema = z.object({ role: z.enum(["admin", "member"]) });

/** Cambia el tipo de cuenta. En la práctica, solo el power user. */
export const PATCH = withAdmin(async (session, req: Request, ctx: Ctx) => {
  const body = await parseBody(req, tipoSchema);
  if (!body.ok) return body.response;
  const { id } = await ctx.params;
  return respuestaDeCuenta(await cambiarTipo(session, id, body.data.role));
});

/** Borra la cuenta; lo del negocio (citas, cobros, conversaciones) se queda. */
export const DELETE = withAdmin(async (session, _req: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  return respuestaDeCuenta(await borrarCuenta(session, id));
});
