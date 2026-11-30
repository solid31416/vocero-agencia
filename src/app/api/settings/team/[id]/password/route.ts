import { z } from "zod";
import { parseBody, withAdmin } from "@/lib/api";
import { restablecerContrasena } from "@/server/barberia/cuentas";
import { respuestaDeCuenta } from "@/server/barberia/cuentas-http";

export const dynamic = "force-dynamic";

const passwordSchema = z.object({ password: z.string().min(8).max(128) });

/** Pone una contraseña temporal nueva y cierra las sesiones de esa cuenta. */
export const PUT = withAdmin(
  async (session, req: Request, ctx: { params: Promise<{ id: string }> }) => {
    const body = await parseBody(req, passwordSchema);
    if (!body.ok) return body.response;
    const { id } = await ctx.params;
    return respuestaDeCuenta(await restablecerContrasena(session, id, body.data.password));
  }
);
