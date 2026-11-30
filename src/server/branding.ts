import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import {
  DEFAULT_BRANDING,
  NOMBRE_PROVISIONAL_BARBERIA,
  normalizeBranding,
  type Branding,
} from "@/lib/branding";
import { agendaEnabled } from "@/server/agenda/flag";

/** Marca guardada en organization.metadata (JSON de Better Auth). */

/** La marca antes de que el dueño ponga la suya (con agenda: barbería). */
function marcaDeFabrica(): Branding {
  return agendaEnabled() ? { ...DEFAULT_BRANDING, name: NOMBRE_PROVISIONAL_BARBERIA } : DEFAULT_BRANDING;
}

function parseMetadata(metadata: string | null): Record<string, unknown> {
  if (!metadata) return {};
  try {
    const parsed = JSON.parse(metadata) as unknown;
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Marca + a qué organización pertenece.
 *
 * El icono se guarda como archivo en `MEDIA_DIR/{organizationId}/favicon`, así
 * que servirlo necesita el id — y la ruta que lo sirve es pública (el login
 * también tiene pestaña), donde no hay sesión de la que sacarlo.
 */
export async function getBrandingContext(
  organizationId?: string | null
): Promise<{ organizationId: string | null; branding: Branding }> {
  const db = getDb();
  const rows = organizationId
    ? await db
        .select({ id: schema.organization.id, metadata: schema.organization.metadata })
        .from(schema.organization)
        .where(eq(schema.organization.id, organizationId))
        .limit(1)
    : // Sin sesión (login, layout raíz): la única organización de la instancia.
      await db
        .select({ id: schema.organization.id, metadata: schema.organization.metadata })
        .from(schema.organization)
        .limit(1);
  const fabrica = marcaDeFabrica();
  if (!rows[0]) return { organizationId: null, branding: fabrica };
  const meta = parseMetadata(rows[0].metadata);
  const guardada = (meta.branding as Partial<Branding> | undefined) ?? {};
  return {
    organizationId: rows[0].id,
    branding: normalizeBranding({ ...guardada, name: guardada.name?.trim() || fabrica.name }),
  };
}

export async function getBranding(
  organizationId?: string | null
): Promise<Branding> {
  return (await getBrandingContext(organizationId)).branding;
}

export async function saveBranding(
  organizationId: string,
  branding: Branding
): Promise<void> {
  const db = getDb();
  const rows = await db
    .select({ metadata: schema.organization.metadata })
    .from(schema.organization)
    .where(eq(schema.organization.id, organizationId))
    .limit(1);
  const meta = parseMetadata(rows[0]?.metadata ?? null);
  meta.branding = normalizeBranding(branding);
  await db
    .update(schema.organization)
    .set({ metadata: JSON.stringify(meta) })
    .where(eq(schema.organization.id, organizationId));
}
