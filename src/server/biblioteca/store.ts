import { and, desc, eq, sql } from "drizzle-orm";
import { boolean, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { customAlphabet } from "nanoid";
import { getDb } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { borrarMedia, guardarMedia, leerMedia } from "@/lib/storage/medios";
import { formatoDe, type EjemploDto, type EnvioPrevio } from "@/lib/biblioteca";

/**
 * Módulo de la agencia — lo que guarda la Biblioteca.
 *
 * Como los demás módulos, sus tablas NO van en `drizzle/`: se crean solas,
 * idempotentes, la primera vez. El archivo vive donde viven los adjuntos del
 * CRM (el volumen `/data/media`), con su id como nombre.
 */

export const archivo = pgTable("agencia_biblioteca", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  titulo: text("titulo").notNull(),
  giro: text("giro").notNull(),
  mime: text("mime").notNull(),
  nombreArchivo: text("nombre_archivo").notNull(),
  tamano: integer("tamano").notNull(),
  activo: boolean("activo").notNull().default(true),
  creadoPor: text("creado_por"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const envio = pgTable("agencia_biblioteca_envio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  archivoId: text("archivo_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  messageId: text("message_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type FilaArchivo = typeof archivo.$inferSelect;

const nano = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 20);

let listas: Promise<void> | null = null;

export function asegurarTablas(): Promise<void> {
  listas ??= crear().catch((err) => {
    listas = null;
    throw err;
  });
  return listas;
}

async function crear(): Promise<void> {
  const db = getDb();
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS agencia_biblioteca (
      id text PRIMARY KEY,
      organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      titulo text NOT NULL,
      giro text NOT NULL,
      mime text NOT NULL,
      nombre_archivo text NOT NULL,
      tamano integer NOT NULL,
      activo boolean NOT NULL DEFAULT true,
      creado_por text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS agencia_biblioteca_org_idx ON agencia_biblioteca (organization_id, created_at)`
  );
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS agencia_biblioteca_envio (
      id text PRIMARY KEY,
      organization_id text NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      archivo_id text NOT NULL REFERENCES agencia_biblioteca(id) ON DELETE CASCADE,
      conversation_id text NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
      message_id text,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  await db.execute(
    sql`CREATE INDEX IF NOT EXISTS agencia_biblioteca_envio_conv_idx ON agencia_biblioteca_envio (organization_id, conversation_id, created_at)`
  );
}

export function aDto(f: FilaArchivo, envios = 0): EjemploDto {
  return {
    id: f.id,
    titulo: f.titulo,
    giro: f.giro,
    formato: formatoDe(f.mime),
    nombreArchivo: f.nombreArchivo,
    tamano: f.tamano,
    activo: f.activo,
    envios,
  };
}

/** Todos los ejemplos, el más nuevo primero, con cuántas veces se mandó cada uno. */
export async function listarArchivos(organizationId: string): Promise<EjemploDto[]> {
  await asegurarTablas();
  const db = getDb();
  const [filas, conteos] = await Promise.all([
    db
      .select()
      .from(archivo)
      .where(scoped(archivo.organizationId, organizationId))
      .orderBy(desc(archivo.createdAt)),
    db
      .select({ archivoId: envio.archivoId, n: sql<number>`count(*)::int` })
      .from(envio)
      .where(scoped(envio.organizationId, organizationId))
      .groupBy(envio.archivoId),
  ]);
  const porArchivo = new Map(conteos.map((c) => [c.archivoId, c.n]));
  return filas.map((f) => aDto(f, porArchivo.get(f.id) ?? 0));
}

export async function leerArchivo(organizationId: string, id: string): Promise<FilaArchivo | null> {
  await asegurarTablas();
  const [fila] = await getDb()
    .select()
    .from(archivo)
    .where(and(scoped(archivo.organizationId, organizationId), eq(archivo.id, id)))
    .limit(1);
  return fila ?? null;
}

/** Guarda el binario y su fila; si la fila falla, el binario no se queda huérfano. */
export async function crearArchivo(input: {
  organizationId: string;
  titulo: string;
  giro: string;
  mime: string;
  nombreArchivo: string;
  data: Buffer;
  creadoPor: string | null;
}): Promise<FilaArchivo> {
  await asegurarTablas();
  const { data, ...meta } = input;
  const id = `bib_${nano()}`;
  await guardarMedia(input.organizationId, id, data, input.mime);
  try {
    const [fila] = await getDb()
      .insert(archivo)
      .values({
        ...meta,
        id,
        nombreArchivo: input.nombreArchivo.slice(0, 200) || "archivo",
        tamano: data.byteLength,
      })
      .returning();
    return fila!;
  } catch (err) {
    await borrarMedia(input.organizationId, id).catch(() => undefined);
    throw err;
  }
}

export async function cambiarArchivo(
  organizationId: string,
  id: string,
  cambios: { titulo?: string; giro?: string; activo?: boolean }
): Promise<FilaArchivo | null> {
  await asegurarTablas();
  const [fila] = await getDb()
    .update(archivo)
    .set({ ...cambios, updatedAt: new Date() })
    .where(and(scoped(archivo.organizationId, organizationId), eq(archivo.id, id)))
    .returning();
  return fila ?? null;
}

/** Borra la fila (y sus envíos, en cascada) y luego el binario. */
export async function borrarArchivo(organizationId: string, id: string): Promise<boolean> {
  await asegurarTablas();
  const borradas = await getDb()
    .delete(archivo)
    .where(and(scoped(archivo.organizationId, organizationId), eq(archivo.id, id)))
    .returning({ id: archivo.id });
  if (borradas.length === 0) return false;
  await borrarMedia(organizationId, id).catch(() => undefined);
  return true;
}

export function leerBinario(organizationId: string, id: string): Promise<Buffer> {
  return leerMedia(organizationId, id);
}

export async function registrarEnvio(input: {
  organizationId: string;
  archivoId: string;
  conversationId: string;
  messageId: string | null;
}): Promise<void> {
  await asegurarTablas();
  await getDb()
    .insert(envio)
    .values({ id: `bie_${nano()}`, ...input });
}

/** Lo que se le ha mandado a esta conversación, y cuándo. */
export async function enviosDe(
  organizationId: string,
  conversationId: string
): Promise<EnvioPrevio[]> {
  await asegurarTablas();
  return getDb()
    .select({ archivoId: envio.archivoId, enviadoEn: envio.createdAt })
    .from(envio)
    .where(
      and(
        scoped(envio.organizationId, organizationId),
        eq(envio.conversationId, conversationId)
      )
    );
}
