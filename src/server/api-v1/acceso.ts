import { and, eq } from "drizzle-orm";
import { esPowerUser } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";

/**
 * 069 — Qué puede hacer HOY la persona detrás de una llave o de una app
 * conectada por OAuth.
 *
 * Barbería: conectar sistemas de fuera es técnico, así que solo le sirve al
 * power user (`owner`). Por aquí también se lee la configuración del agente y
 * de la IA, que el administrador y su equipo no ven. Si a la persona la sacan
 * o le cambian el rol, su llave y sus apps dejan de servir solas.
 */
export const CAPACIDADES = ["read", "operate", "configure"] as const;
export type Capacidad = (typeof CAPACIDADES)[number];

/** El rol vigente de la persona en la organización, o null si ya no es del equipo. */
export async function rolVigente(userId: string, organizationId: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ role: schema.member.role })
    .from(schema.member)
    .where(and(eq(schema.member.userId, userId), eq(schema.member.organizationId, organizationId)))
    .limit(1);
  return row?.role ?? null;
}

export function rolPuede(role: string, capacidad: string): boolean {
  return esPowerUser(role) && (CAPACIDADES as readonly string[]).includes(capacidad);
}
