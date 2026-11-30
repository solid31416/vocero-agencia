import { eq, ne } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAdmin } from "@/lib/api";
import { getAuth, runInternalSignup } from "@/lib/auth";
import { esPowerUser, rolesQuePuedeCrear } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { puedeAdministrar } from "@/server/barberia/cuentas";

export const dynamic = "force-dynamic";

export const GET = withAdmin(async (session) => {
  const db = getDb();
  const members = await db
    .select({
      id: schema.member.id,
      userId: schema.member.userId,
      role: schema.member.role,
      createdAt: schema.member.createdAt,
      name: schema.user.name,
      email: schema.user.email,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
    // El administrador ve a su equipo, no la cuenta de quien le da soporte.
    .where(
      esPowerUser(session.role)
        ? scoped(schema.member.organizationId, session.organizationId)
        : scoped(schema.member.organizationId, session.organizationId, ne(schema.member.role, "owner"))
    );
  return Response.json({
    puedeCrear: rolesQuePuedeCrear(session.role),
    members: members.map((m) => ({
      id: m.id,
      role: m.role,
      name: m.name,
      email: m.email,
      createdAt: m.createdAt.toISOString(),
      // Si quien mira puede restablecerla o borrarla (el servidor lo revisa
      // otra vez al hacerlo).
      administrable: puedeAdministrar(session, m),
    })),
  });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  // Nunca `owner`: el power user es solo la primera cuenta.
  role: z.enum(["admin", "member"]).default("member"),
});

/**
 * Alta de cuenta: email + contraseña temporal (FR-061). El power user crea
 * administradores y equipo; el administrador, solo equipo.
 */
export const POST = withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  if (!rolesQuePuedeCrear(session.role).includes(body.data.role)) {
    return apiError(403, "forbidden", "No puedes crear cuentas de ese tipo");
  }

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
      role: body.data.role,
    })
    .onConflictDoNothing();

  return Response.json({ ok: true }, { status: 201 });
});
