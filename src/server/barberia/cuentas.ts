import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { rolesQuePuedeCrear } from "@/lib/auth/roles";
import type { SessionContext } from "@/lib/auth/session";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { cerrarConexiones } from "@/server/events/conexiones";

/**
 * Barbería — cambiar el tipo, restablecer la contraseña y borrar cuentas que
 * ya existen (Ajustes → Equipo).
 *
 * Cada quien administra los mismos tipos de cuenta que puede crear: el power
 * user, administradores y equipo; el administrador, solo equipo. Por eso nadie
 * toca la cuenta del power user, y un administrador tampoco la suya ni la de
 * otro administrador.
 */
export type Motivo = "no_encontrada" | "sin_permiso" | "sin_contrasena";
export type Resultado = { ok: true } | { ok: false; motivo: Motivo };

type Tx = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

export function puedeAdministrar(
  session: Pick<SessionContext, "userId" | "role">,
  cuenta: { userId: string; role: string }
): boolean {
  return (
    cuenta.userId !== session.userId &&
    (rolesQuePuedeCrear(session.role) as string[]).includes(cuenta.role)
  );
}

/**
 * Busca la cuenta y la bloquea hasta terminar: si alguien le cambia el tipo al
 * mismo tiempo, el permiso se revisa con el tipo ya cambiado.
 */
async function conCuenta(
  session: SessionContext,
  memberId: string,
  accion: (tx: Tx, userId: string) => Promise<Resultado>
): Promise<Resultado> {
  let userId = "";
  const r = await getDb().transaction(async (tx): Promise<Resultado> => {
    const [cuenta] = await tx
      .select({ userId: schema.member.userId, role: schema.member.role })
      .from(schema.member)
      .where(
        scoped(schema.member.organizationId, session.organizationId, eq(schema.member.id, memberId))
      )
      .for("update")
      .limit(1);
    if (!cuenta) return { ok: false, motivo: "no_encontrada" };
    if (!puedeAdministrar(session, cuenta)) return { ok: false, motivo: "sin_permiso" };
    userId = cuenta.userId;
    return accion(tx, cuenta.userId);
  });
  // Después del commit: lo que siga abierto vuelve a pasar por la puerta.
  if (r.ok) cerrarConexiones(userId);
  return r;
}

export function cambiarTipo(
  session: SessionContext,
  memberId: string,
  role: "admin" | "member"
): Promise<Resultado> {
  return conCuenta(session, memberId, async (tx) => {
    if (!rolesQuePuedeCrear(session.role).includes(role)) {
      return { ok: false, motivo: "sin_permiso" };
    }
    await tx
      .update(schema.member)
      .set({ role })
      .where(
        scoped(schema.member.organizationId, session.organizationId, eq(schema.member.id, memberId))
      );
    return { ok: true };
  });
}

/** Contraseña temporal nueva. Cierra todas las sesiones de esa cuenta. */
export async function restablecerContrasena(
  session: SessionContext,
  memberId: string,
  password: string
): Promise<Resultado> {
  return conCuenta(session, memberId, async (tx, userId) => {
    const cambiadas = await tx
      .update(schema.account)
      // La misma función con la que el inicio de sesión la revisa.
      .set({ password: await hashPassword(password), updatedAt: new Date() })
      .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "credential")))
      .returning({ id: schema.account.id });
    if (cambiadas.length === 0) return { ok: false, motivo: "sin_contrasena" };
    await tx.delete(schema.session).where(eq(schema.session.userId, userId));
    return { ok: true };
  });
}

/**
 * Borra la cuenta: se van su contraseña, sus sesiones, los chats que fijó y
 * las llaves o apps que haya conectado. Las citas, los cobros y las
 * conversaciones se quedan; sus notas también, sin su nombre.
 */
export function borrarCuenta(session: SessionContext, memberId: string): Promise<Resultado> {
  return conCuenta(session, memberId, async (tx, userId) => {
    // Una instancia = un negocio: la cuenta no pertenece a ningún otro. Lo
    // demás se va por las llaves foráneas (`on delete cascade` / `set null`).
    await tx.delete(schema.user).where(eq(schema.user.id, userId));
    return { ok: true };
  });
}
