import { desc, eq, gt, gte, inArray, isNotNull, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  armarTexto,
  armarVariables,
  esHoraDeEscribir,
  MIN_SEMANAS,
  primerNombre,
  rangoDeCortes,
  semanasDelCliente,
  tocaVolver,
  type ConfigVuelve,
} from "@/lib/vuelve";
import {
  chatDeWhatsapp,
  enviado,
  fallido,
  mandarPlantilla,
  type ResultadoAviso,
} from "@/server/barberia/avisos";
import { sendText, SendError } from "@/server/inbox/send";
import { vuelveEnabled } from "./flag";
import { apartarEnvio, cerrarEnvio, configsActivas } from "./store";

/**
 * Barbería — el revisor de «Vuelve por tu corte». Cada 15 minutos, en el mismo
 * proceso, busca a los clientes cuyo ÚLTIMO corte cumplió el plazo y les
 * escribe por su conversación de WhatsApp.
 *
 * - Solo cuenta como corte una cita marcada como realizada.
 * - El plazo es de cada cliente (`semanasDelCliente`): lo que dijo en su
 *   ficha, si no lo que se aprende de sus visitas, si no el general.
 * - Solo escribe de 10:00 a 20:00, hora del negocio; lo demás espera.
 * - «Último»: ninguna cita activa (agendada o realizada) después de ese corte.
 *   Eso también excluye a quien ya tiene su siguiente cita apartada.
 * - Ventana de 24 h abierta → el texto del dueño. Cerrada → la plantilla
 *   aprobada; sin plantilla se omite y queda anotado por qué. Quien no tiene
 *   conversación también recibe la plantilla.
 * - Si es seguro que no salió, se intenta otra vez al día siguiente, dentro
 *   de los 7 días de gracia. Si quizá salió, no se repite.
 * - Nunca citas de prueba ni bloqueos. Un fallo aquí jamás tumba nada.
 */

const INTERVALO_MS = 15 * 60_000;
/** Cuántos días de visitas se miran para el ritmo de cada cliente. */
const HISTORIAL_DIAS = 365;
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
  const [ajustes] = await db
    .select({ timezone: schema.calendarSettings.timezone })
    .from(schema.calendarSettings)
    .where(scoped(schema.calendarSettings.organizationId, organizationId))
    .limit(1);
  if (!esHoraDeEscribir(ahora, ajustes?.timezone ?? "America/Mexico_City")) return 0;

  // Cada cliente tiene su plazo (lo que dijo, o lo que se aprende de sus
  // visitas), así que se traen sus cortes del último año y se decide aquí.
  const { desde, hasta } = rangoDeCortes(ahora, MIN_SEMANAS, HISTORIAL_DIAS);

  const cortes = await db
    .select({
      contactId: schema.booking.contactId,
      corteEn: schema.booking.scheduledAt,
      contacto: schema.contact.name,
      ficha: schema.contact.ficha,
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
        eq(schema.booking.status, "realizada"),
        eq(schema.booking.isTest, false),
        isNotNull(schema.booking.contactId),
        gte(schema.booking.scheduledAt, desde),
        lte(schema.booking.scheduledAt, hasta)
      )
    )
    .orderBy(desc(schema.booking.scheduledAt));
  if (!cortes.length) return 0;

  // Las visitas de cada cliente, de la más reciente a la más vieja.
  const porCliente = new Map<string, typeof cortes>();
  for (const c of cortes) {
    const lista = porCliente.get(c.contactId!) ?? [];
    lista.push(c);
    porCliente.set(c.contactId!, lista);
  }

  let enviados = 0;
  for (const [contactId, visitas] of porCliente) {
    const c = visitas[0]!; // su último corte
    const { semanas } = semanasDelCliente(
      c.ficha,
      visitas.map((v) => v.corteEn),
      config.semanas
    );
    // Primero la cuenta (sin base); la cita de después solo si ya le toca.
    if (!tocaVolver(ahora, c.corteEn, semanas, { citaPorVenir: false, yaSeLeEscribio: false })) continue;
    if (await citaDespues(organizationId, contactId, c.corteEn)) continue;

    const id = await apartarEnvio(
      { organizationId, contactId, corteEn: c.corteEn, contacto: c.contacto ?? "" },
      ahora
    );
    if (!id) continue; // ya se le escribió por este corte, o todavía no toca reintentar
    const r = await mandar(organizationId, config, contactId, {
      nombre: primerNombre(c.contacto),
      semanas,
      barbero: c.barbero,
      servicio: c.servicio,
    });
    await cerrarEnvio(id, r, ahora);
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
): Promise<ResultadoAviso> {
  const conversationId = await chatDeWhatsapp(organizationId, contactId);
  if (conversationId) {
    try {
      await sendText({ organizationId, conversationId, text: armarTexto(config.texto, valores) });
      return enviado("Texto (ventana abierta)");
    } catch (err) {
      if (!(err instanceof SendError && err.code === "window_closed")) return fallido(err);
    }
  }
  return mandarPlantilla({
    organizationId,
    contactId,
    conversationId,
    plantillaId: config.plantillaId,
    variables: armarVariables(config.variables, valores),
  });
}
