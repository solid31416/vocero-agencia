import { and, desc, eq, gt, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  armarTexto,
  armarVariables,
  primerNombre,
  rangoDeCortes,
  tocaVolver,
  type ConfigVuelve,
} from "@/lib/vuelve";
import { sendText, SendError } from "@/server/inbox/send";
import { sendTemplate } from "@/server/whatsapp/templates";
import { vuelveEnabled } from "./flag";
import { apartarEnvio, cerrarEnvio, configsActivas } from "./store";

/**
 * Barbería — el revisor de «Vuelve por tu corte». Cada 15 minutos, en el mismo
 * proceso, busca a los clientes cuyo ÚLTIMO corte cumplió el plazo y les
 * escribe por su conversación de WhatsApp.
 *
 * - «Último»: ninguna cita activa (agendada o realizada) después de ese corte.
 *   Eso también excluye a quien ya tiene su siguiente cita apartada.
 * - Ventana de 24 h abierta → el texto del dueño. Cerrada → la plantilla
 *   aprobada; sin plantilla se omite y queda anotado por qué.
 * - Nunca citas de prueba ni bloqueos. Un fallo aquí jamás tumba nada.
 */

const INTERVALO_MS = 15 * 60_000;
const ACTIVAS = ["agendada", "realizada"] as const;

type Estado = { timer: ReturnType<typeof setInterval> | null; corriendo: boolean };
const g = globalThis as unknown as { __voceroVuelve?: Estado };
function estado(): Estado {
  g.__voceroVuelve ??= { timer: null, corriendo: false };
  return g.__voceroVuelve;
}

export function iniciarVuelve(): void {
  if (!vuelveEnabled()) return;
  const e = estado();
  if (e.timer) return;
  e.timer = setInterval(() => void tandaVuelve(), INTERVALO_MS);
  e.timer.unref?.();
  // La primera pasada poco después de arrancar, sin esperar 15 minutos.
  setTimeout(() => void tandaVuelve(), 30_000).unref?.();
  console.log("[vuelve] revisor encendido (cada 15 minutos)");
}

/** Una pasada. Exportada para las pruebas y para correrla a mano. */
export async function tandaVuelve(ahora = new Date()): Promise<number> {
  const e = estado();
  if (e.corriendo) return 0;
  e.corriendo = true;
  let enviados = 0;
  try {
    for (const { organizationId, config } of await configsActivas()) {
      enviados += await revisarOrganizacion(organizationId, config, ahora).catch((err) => {
        console.error(`[vuelve] ${organizationId}:`, err);
        return 0;
      });
    }
  } catch (err) {
    console.error("[vuelve] la tanda falló:", err);
  } finally {
    e.corriendo = false;
  }
  return enviados;
}

async function revisarOrganizacion(organizationId: string, config: ConfigVuelve, ahora: Date): Promise<number> {
  const db = getDb();
  const { desde, hasta } = rangoDeCortes(ahora, config.semanas);

  const cortes = await db
    .select({
      contactId: schema.booking.contactId,
      corteEn: schema.booking.scheduledAt,
      contacto: schema.contact.name,
      barbero: schema.barbero.name,
      servicio: schema.servicio.name,
    })
    .from(schema.booking)
    .innerJoin(schema.contact, eq(schema.booking.contactId, schema.contact.id))
    .leftJoin(schema.barbero, eq(schema.booking.barberoId, schema.barbero.id))
    .leftJoin(schema.servicio, eq(schema.booking.servicioId, schema.servicio.id))
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.kind, "session"),
        inArray(schema.booking.status, [...ACTIVAS]),
        eq(schema.booking.isTest, false),
        isNotNull(schema.booking.contactId),
        gte(schema.booking.scheduledAt, desde),
        lte(schema.booking.scheduledAt, hasta)
      )
    )
    .orderBy(desc(schema.booking.scheduledAt));
  if (!cortes.length) return 0;

  let enviados = 0;
  const vistos = new Set<string>();
  for (const c of cortes) {
    const contactId = c.contactId!;
    if (vistos.has(contactId)) continue; // el más reciente ya decidió
    vistos.add(contactId);

    const despues = await citaDespues(organizationId, contactId, c.corteEn);
    if (!tocaVolver(ahora, c.corteEn, config.semanas, { citaPorVenir: despues, yaSeLeEscribio: false })) {
      continue;
    }

    const id = await apartarEnvio({ organizationId, contactId, corteEn: c.corteEn, contacto: c.contacto ?? "" });
    if (!id) continue; // ya se le escribió por este corte
    const r = await mandar(organizationId, config, contactId, {
      nombre: primerNombre(c.contacto),
      semanas: config.semanas,
      barbero: c.barbero,
      servicio: c.servicio,
    });
    await cerrarEnvio(id, r.estado, r.detalle);
    if (r.estado === "enviado") enviados += 1;
  }
  return enviados;
}

/** ¿Hay otra cita activa del cliente después de ese corte (pasada o por venir)? */
async function citaDespues(organizationId: string, contactId: string, corteEn: Date): Promise<boolean> {
  const [fila] = await getDb()
    .select({ id: schema.booking.id })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.contactId, contactId),
        eq(schema.booking.kind, "session"),
        inArray(schema.booking.status, [...ACTIVAS]),
        eq(schema.booking.isTest, false),
        gt(schema.booking.scheduledAt, corteEn)
      )
    )
    .limit(1);
  return Boolean(fila);
}

async function mandar(
  organizationId: string,
  config: ConfigVuelve,
  contactId: string,
  valores: Parameters<typeof armarTexto>[1]
): Promise<{ estado: "enviado" | "omitido" | "fallido"; detalle: string | null }> {
  const [conv] = await getDb()
    .select({ id: schema.conversation.id })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        and(
          eq(schema.conversation.contactId, contactId),
          eq(schema.conversation.channel, "whatsapp"),
          eq(schema.conversation.isTest, false)
        )
      )
    )
    .orderBy(desc(schema.conversation.lastMessageAt))
    .limit(1);
  if (!conv) return { estado: "omitido", detalle: "El cliente no tiene conversación de WhatsApp" };

  try {
    await sendText({ organizationId, conversationId: conv.id, text: armarTexto(config.texto, valores) });
    return { estado: "enviado", detalle: "Texto (ventana abierta)" };
  } catch (err) {
    if (!(err instanceof SendError && err.code === "window_closed")) {
      return { estado: "fallido", detalle: err instanceof Error ? err.message : String(err) };
    }
  }

  if (!config.plantillaId) {
    return { estado: "omitido", detalle: "Ventana de 24 h cerrada y sin plantilla elegida" };
  }
  try {
    await sendTemplate({
      organizationId,
      conversationId: conv.id,
      templateId: config.plantillaId,
      variables: armarVariables(config.variables, valores),
    });
    return { estado: "enviado", detalle: "Plantilla (ventana cerrada)" };
  } catch (err) {
    return { estado: "fallido", detalle: err instanceof Error ? err.message : String(err) };
  }
}
