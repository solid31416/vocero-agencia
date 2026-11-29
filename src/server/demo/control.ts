import { eq, sql } from "drizzle-orm";
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { tocaReiniciar } from "@/lib/demo";
import { resolveInstanceOrg } from "@/server/bot/auth";
import { demoEnabled } from "./flag";
import { borrarTodo, sembrar } from "./semilla";

/**
 * Barbería — cuándo se llena y se reinicia la demo: la primera vez que el
 * dueño entra (ya registrado) y luego cada madrugada, para que cada prospecto
 * la encuentre limpia. Un candado en memoria evita dos reinicios a la vez.
 */

const demoTabla = pgTable("agencia_demo", {
  organizationId: text("organization_id").primaryKey(),
  reiniciadoEn: timestamp("reiniciado_en").notNull(),
});

let lista: Promise<void> | null = null;
function asegurarTabla(): Promise<void> {
  lista ??= getDb()
    .execute(
      sql`CREATE TABLE IF NOT EXISTS agencia_demo (
        organization_id text PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
        reiniciado_en timestamp NOT NULL
      )`
    )
    .then(() => undefined)
    .catch((err) => {
      lista = null;
      throw err;
    });
  return lista;
}

const g = globalThis as unknown as { __voceroDemo?: Map<string, Promise<Date>>; __voceroDemoTimer?: ReturnType<typeof setInterval> };

export async function ultimoReinicio(organizationId: string): Promise<Date | null> {
  await asegurarTabla();
  const [fila] = await getDb().select().from(demoTabla).where(eq(demoTabla.organizationId, organizationId)).limit(1);
  return fila?.reiniciadoEn ?? null;
}

/** Borra todo y vuelve a sembrar la barbería de ejemplo. */
export function reiniciarDemo(organizationId: string, ahora = new Date()): Promise<Date> {
  g.__voceroDemo ??= new Map();
  const enCurso = g.__voceroDemo.get(organizationId);
  if (enCurso) return enCurso;
  const p = (async () => {
    await asegurarTabla();
    await borrarTodo(organizationId);
    const r = await sembrar(organizationId, ahora);
    await getDb()
      .insert(demoTabla)
      .values({ organizationId, reiniciadoEn: ahora })
      .onConflictDoUpdate({ target: demoTabla.organizationId, set: { reiniciadoEn: ahora } });
    console.log(`[demo] barbería de ejemplo lista: ${r.clientes} clientes, ${r.citas} citas`);
    return ahora;
  })().finally(() => g.__voceroDemo?.delete(organizationId));
  g.__voceroDemo.set(organizationId, p);
  return p;
}

/** La primera vez (sin siembra todavía) la llena. Barato si ya está. */
export async function asegurarSembrada(organizationId: string): Promise<Date | null> {
  if (!demoEnabled()) return null;
  return (await ultimoReinicio(organizationId)) ?? (await reiniciarDemo(organizationId));
}

export async function revisarDemo(ahora = new Date()): Promise<boolean> {
  if (!demoEnabled()) return false;
  const org = await resolveInstanceOrg();
  if (!org) return false; // nadie se ha registrado todavía
  if (!tocaReiniciar(await ultimoReinicio(org), ahora)) return false;
  await reiniciarDemo(org, ahora);
  return true;
}

export function iniciarDemo(): void {
  if (!demoEnabled() || g.__voceroDemoTimer) return;
  const pasada = () => void revisarDemo().catch((err) => console.error("[demo] reinicio:", err));
  g.__voceroDemoTimer = setInterval(pasada, 30 * 60_000);
  g.__voceroDemoTimer.unref?.();
  setTimeout(pasada, 20_000).unref?.();
  console.log("[demo] instancia de demostración: se reinicia cada día desde las 4:00");
}
