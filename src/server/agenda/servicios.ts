import { and, asc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";

/**
 * Barbería — El catálogo de servicios: nombre, precio y duración.
 *
 * El agente lo recibe como parte de su conocimiento (`textoDeServicios`), así
 * contesta «¿cuánto cuesta el corte?» con el precio real y no uno inventado.
 * Como los barberos, no se borran: se desactivan.
 */

export type Servicio = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  durationMinutes: number;
  active: boolean;
  position: number;
};

type Row = typeof schema.servicio.$inferSelect;

function toServicio(r: Row): Servicio {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    priceCents: r.priceCents,
    durationMinutes: r.durationMinutes,
    active: r.active,
    position: r.position,
  };
}

export async function listServicios(
  organizationId: string,
  opts?: { soloActivos?: boolean }
): Promise<Servicio[]> {
  const rows = await getDb()
    .select()
    .from(schema.servicio)
    .where(
      opts?.soloActivos
        ? scoped(
            schema.servicio.organizationId,
            organizationId,
            eq(schema.servicio.active, true)
          )
        : scoped(schema.servicio.organizationId, organizationId)
    )
    .orderBy(asc(schema.servicio.position), asc(schema.servicio.createdAt));
  return rows.map(toServicio);
}

export class ServicioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServicioError";
  }
}

export type ServicioInput = {
  name?: string;
  description?: string | null;
  priceCents?: number;
  durationMinutes?: number;
  active?: boolean;
  position?: number;
};

function limpiarNombre(name: string | undefined): string {
  const limpio = (name ?? "").trim().replace(/\s+/g, " ");
  if (!limpio) throw new ServicioError("El servicio necesita un nombre");
  if (limpio.length > 80) throw new ServicioError("El nombre es muy largo (máximo 80)");
  return limpio;
}

function limpiarPrecio(c: number): number {
  if (!Number.isFinite(c) || c < 0) throw new ServicioError("Precio inválido");
  return Math.round(c);
}

function limpiarDuracion(m: number): number {
  if (!Number.isFinite(m) || m < 5 || m > 480) {
    throw new ServicioError("La duración va de 5 a 480 minutos");
  }
  return Math.round(m);
}

export async function createServicio(
  organizationId: string,
  input: ServicioInput
): Promise<Servicio> {
  const existentes = await listServicios(organizationId);
  const rows = await getDb()
    .insert(schema.servicio)
    .values({
      id: newId("servicio"),
      organizationId,
      name: limpiarNombre(input.name),
      description: (input.description ?? "").trim() || null,
      priceCents: limpiarPrecio(input.priceCents ?? 0),
      durationMinutes: limpiarDuracion(input.durationMinutes ?? 30),
      active: input.active ?? true,
      position: input.position ?? existentes.length,
    })
    .returning();
  return toServicio(rows[0]!);
}

export async function updateServicio(
  organizationId: string,
  id: string,
  input: ServicioInput
): Promise<Servicio> {
  const set: Partial<typeof schema.servicio.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined) set.name = limpiarNombre(input.name);
  if (input.description !== undefined) set.description = (input.description ?? "").trim() || null;
  if (input.priceCents !== undefined) set.priceCents = limpiarPrecio(input.priceCents);
  if (input.durationMinutes !== undefined) set.durationMinutes = limpiarDuracion(input.durationMinutes);
  if (input.active !== undefined) set.active = input.active;
  if (input.position !== undefined) set.position = Math.max(0, Math.round(input.position));

  const rows = await getDb()
    .update(schema.servicio)
    .set(set)
    .where(
      and(
        eq(schema.servicio.organizationId, organizationId),
        eq(schema.servicio.id, id)
      )
    )
    .returning();
  if (!rows[0]) throw new ServicioError("Servicio no encontrado");
  return toServicio(rows[0]);
}

/** "$250.00" — pesos con dos decimales. */
export function formatoPrecio(cents: number): string {
  return `$${(cents / 100).toLocaleString("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * PURA: el catálogo como texto para el conocimiento del agente, o null si no
 * hay servicios activos (sin bloque, el agente no afirma precios).
 */
export function textoDeServicios(servicios: Servicio[]): string | null {
  const activos = servicios.filter((s) => s.active);
  if (activos.length === 0) return null;
  return [
    "Servicios y precios de la barbería (precios reales; no inventes otros):",
    ...activos.map(
      (s) =>
        `- ${s.name}: ${formatoPrecio(s.priceCents)}, ${s.durationMinutes} min` +
        (s.description ? ` — ${s.description}` : "")
    ),
  ].join("\n");
}
