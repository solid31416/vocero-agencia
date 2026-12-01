import { and, asc, count, eq, gte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { normalizeWeeklyHours, type WeeklyHours } from "@/server/agenda/settings";

/**
 * Barbería — Los barberos: una agenda por barbero, todas con el mismo número.
 *
 * Sin barberos activos la agenda es la de siempre (una sola, la del negocio).
 * Con uno o más, cada horario libre es DE alguien y la cita queda a su nombre.
 *
 * No se borran: se desactivan. Borrar dejaría sus citas sin barbero y dos de
 * ellas a la misma hora chocarían en el candado de la base.
 */

export type Barbero = {
  id: string;
  name: string;
  description: string | null;
  /** null ⇒ trabaja el horario del negocio. */
  weeklyHours: WeeklyHours | null;
  active: boolean;
  position: number;
};

/** Lo que se le manda al agente en `booking.agendas`. */
export type AgendaDeBarbero = { id: string; name: string; description: string };

type Row = typeof schema.barbero.$inferSelect;

function toBarbero(r: Row): Barbero {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    weeklyHours:
      r.weeklyHours === null || r.weeklyHours === undefined
        ? null
        : normalizeWeeklyHours(r.weeklyHours),
    active: r.active,
    position: r.position,
  };
}

export async function listBarberos(
  organizationId: string,
  opts?: { soloActivos?: boolean }
): Promise<Barbero[]> {
  const rows = await getDb()
    .select()
    .from(schema.barbero)
    .where(
      opts?.soloActivos
        ? scoped(
            schema.barbero.organizationId,
            organizationId,
            eq(schema.barbero.active, true)
          )
        : scoped(schema.barbero.organizationId, organizationId)
    )
    .orderBy(asc(schema.barbero.position), asc(schema.barbero.createdAt));
  return rows.map(toBarbero);
}

/** Los barberos activos en la forma que lee el agente. Vacía sin barberos. */
export async function agendasParaAgente(
  organizationId: string
): Promise<AgendaDeBarbero[]> {
  const barberos = await listBarberos(organizationId, { soloActivos: true });
  return barberos.map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description ?? "",
  }));
}

export class BarberoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BarberoError";
  }
}

export type BarberoInput = {
  name?: string;
  description?: string | null;
  /** null ⇒ el horario del negocio. */
  weeklyHours?: unknown;
  active?: boolean;
  position?: number;
};

function limpiarNombre(name: string | undefined): string {
  const limpio = (name ?? "").trim().replace(/\s+/g, " ");
  if (!limpio) throw new BarberoError("El barbero necesita un nombre");
  if (limpio.length > 60) throw new BarberoError("El nombre es muy largo (máximo 60)");
  return limpio;
}

function limpiarDescripcion(d: string | null | undefined): string | null {
  const limpio = (d ?? "").trim();
  return limpio ? limpio.slice(0, 200) : null;
}

function limpiarHorario(h: unknown): WeeklyHours | null {
  return h === null || h === undefined ? null : normalizeWeeklyHours(h);
}

/** Las citas reales que todavía tiene por delante (desactivarlo no las mueve). */
export async function citasPorVenirDeBarbero(
  organizationId: string,
  barberoId: string,
  now = new Date()
): Promise<number> {
  const [fila] = await getDb()
    .select({ total: count() })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.barberoId, barberoId),
        eq(schema.booking.kind, "session"),
        eq(schema.booking.status, "agendada"),
        eq(schema.booking.isTest, false),
        gte(schema.booking.scheduledAt, now)
      )
    );
  return fila?.total ?? 0;
}

export async function createBarbero(
  organizationId: string,
  input: BarberoInput
): Promise<Barbero> {
  const name = limpiarNombre(input.name);
  const existentes = await listBarberos(organizationId);
  const rows = await getDb()
    .insert(schema.barbero)
    .values({
      id: newId("barbero"),
      organizationId,
      name,
      description: limpiarDescripcion(input.description),
      weeklyHours: limpiarHorario(input.weeklyHours),
      active: input.active ?? true,
      position: input.position ?? existentes.length,
    })
    .returning();
  return toBarbero(rows[0]!);
}

export async function updateBarbero(
  organizationId: string,
  id: string,
  input: BarberoInput
): Promise<Barbero> {
  const set: Partial<typeof schema.barbero.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) set.name = limpiarNombre(input.name);
  if (input.description !== undefined) set.description = limpiarDescripcion(input.description);
  if (input.weeklyHours !== undefined) set.weeklyHours = limpiarHorario(input.weeklyHours);
  if (input.active !== undefined) set.active = input.active;
  if (input.position !== undefined) set.position = Math.max(0, Math.round(input.position));

  const rows = await getDb()
    .update(schema.barbero)
    .set(set)
    .where(
      and(
        eq(schema.barbero.organizationId, organizationId),
        eq(schema.barbero.id, id)
      )
    )
    .returning();
  if (!rows[0]) throw new BarberoError("Barbero no encontrado");
  return toBarbero(rows[0]);
}
