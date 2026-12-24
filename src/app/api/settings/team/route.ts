import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getAuth, runInternalSignup } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

export const dynamic = "force-dynamic";

export const GET = withAuth(async (session) => {
  const db = getDb();
  const members = await db
    .select({
      id: schema.member.id,
      role: schema.member.role,
      createdAt: schema.member.createdAt,
      name: schema.user.name,
      email: schema.user.email,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
    .where(scoped(schema.member.organizationId, session.organizationId))
    // Sin orden fijo, cambiar un rol movería a la persona de lugar en la lista.
    .orderBy(schema.member.createdAt, schema.member.id);
  return Response.json({
    members: members.map((m) => ({
      id: m.id,
      role: m.role,
      name: m.name,
      email: m.email,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  /**
   * TrevinoAI — «Administrador» puede configurar (WhatsApp, IA, ajustes),
   * p. ej. el usuario del revisor de Meta. Por defecto, miembro.
   */
  role: z.enum(["member", "admin"]).optional(),
});

/** Alta de cuenta de equipo (owner only): email + contraseña temporal (FR-061). */
export const POST = withAuth(async (session, req: Request) => {
  if (session.role !== "owner") {
    return apiError(403, "forbidden", "Solo el propietario puede crear cuentas");
  }
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;

  const auth = getAuth();
  let newUserId: string;
  try {
    const result = await runInternalSignup(() =>
      auth.api.signUpEmail({
        body: {
          name: body.data.name,
          email: body.data.email,
          password: body.data.password,
        },
      })
    );
    newUserId = result.user.id;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "No se pudo crear la cuenta";
    if (/exist/i.test(message)) {
      return apiError(409, "duplicate", "Ya existe una cuenta con ese correo");
    }
    return apiError(422, "invalid", message);
  }

  const db = getDb();
  await db
    .insert(schema.member)
    .values({
      id: newId("member"),
      organizationId: session.organizationId,
      userId: newUserId,
      role: body.data.role ?? "member",
    })
    .onConflictDoNothing();

  return Response.json({ ok: true }, { status: 201 });
});

const deleteSchema = z.object({ memberId: z.string().min(1).max(64) });

/**
 * TrevinoAI — Quitar una cuenta del equipo (owner only). Nunca al
 * propietario ni a uno mismo. Sin membresía la cuenta ya no entra
 * (`requireSession`); además se cierran sus sesiones y se borra el usuario
 * si nada más lo referencia, para que el correo quede libre.
 */
export const DELETE = withAuth(async (session, req: Request) => {
  if (session.role !== "owner") {
    return apiError(403, "forbidden", "Solo el propietario puede quitar cuentas");
  }
  const body = await parseBody(req, deleteSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const [fila] = await db
    .select({ id: schema.member.id, userId: schema.member.userId, role: schema.member.role })
    .from(schema.member)
    .where(scoped(schema.member.organizationId, session.organizationId, eq(schema.member.id, body.data.memberId)))
    .limit(1);
  if (!fila) return apiError(404, "not_found", "Esa cuenta no está en tu equipo");
  if (fila.role === "owner" || fila.userId === session.userId) {
    return apiError(422, "invalid", "No se puede quitar al propietario");
  }

  await db
    .delete(schema.member)
    .where(and(eq(schema.member.id, fila.id), eq(schema.member.organizationId, session.organizationId)));
  await db.delete(schema.session).where(eq(schema.session.userId, fila.userId));
  try {
    await db.delete(schema.user).where(eq(schema.user.id, fila.userId));
  } catch {
    // Algo suyo quedó en el CRM (p. ej. mensajes que envió): se conserva el
    // usuario, pero sin membresía ni contraseña ya no puede entrar.
    await db.delete(schema.account).where(eq(schema.account.userId, fila.userId));
  }
  return Response.json({ ok: true });
});
