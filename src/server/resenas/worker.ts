import { desc, eq, gte, isNotNull, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  armarTexto,
  armarVariables,
  filasDeLista,
  GRACIA_DIAS,
  preguntadoHacePoco,
  primerNombre,
  textoEnHilo,
  type ConfigResenas,
  type ValoresResena,
} from "@/lib/resenas";
import { esHoraDeEscribir } from "@/lib/vuelve";
import {
  chatDeWhatsapp,
  enviado,
  fallido,
  mandarPlantilla,
  rechazadoPorMeta,
  type ResultadoAviso,
} from "@/server/barberia/avisos";
import { sendLista, sendText, SendError } from "@/server/inbox/send";
import { resenasEnabled } from "./flag";
import { apartarEnvio, cerrarEnvio, configsActivas, ultimaPregunta } from "./store";

/**
 * Barbería — el revisor de «Califícanos». Cada 15 minutos, en el mismo
 * proceso; solo pregunta a las horas de envío (10:00 y 17:00, hora del
 * negocio), igual que «Vuelve por tu corte».
 *
 * - Solo citas marcadas como realizadas («Asistió») de los últimos 3 días.
 * - Una pregunta por cita, y a un mismo cliente como máximo una vez cada
 *   `diasEntre` días (aunque venga cada semana).
 * - Ventana de 24 h abierta → la lista del 1 al 5 (si Meta no la acepta, el
 *   texto pidiendo un número). Cerrada → la plantilla aprobada; sin
 *   plantilla, no se manda y queda anotado por qué.
 * - Nunca citas de prueba ni bloqueos. Un fallo aquí jamás tumba nada.
 */

const INTERVALO_MS = 15 * 60_000;
const DIA_MS = 86_400_000;

type Estado = { timer: ReturnType<typeof setInterval> | null; corriendo: boolean };
const g = globalThis as unknown as { __voceroResenas?: Estado };
function estado(): Estado {
  g.__voceroResenas ??= { timer: null, corriendo: false };
  return g.__voceroResenas;
}

export function iniciarResenas(): void {
  if (!resenasEnabled()) return;
  const e = estado();
  if (e.timer) return;
  e.timer = setInterval(() => void tandaResenas(), INTERVALO_MS);
  e.timer.unref?.();
  setTimeout(() => void tandaResenas(), 45_000).unref?.();
  console.log("[resenas] revisor encendido (cada 15 minutos)");
}

/** Una pasada. Exportada para las pruebas y para correrla a mano. */
export async function tandaResenas(ahora = new Date()): Promise<number> {
  const e = estado();
  if (e.corriendo) return 0;
  e.corriendo = true;
  let enviados = 0;
  try {
    for (const { organizationId, config } of await configsActivas()) {
      enviados += await revisarOrganizacion(organizationId, config, ahora).catch((err) => {
        console.error(`[resenas] ${organizationId}:`, err);
        return 0;
      });
    }
  } catch (err) {
    console.error("[resenas] la tanda falló:", err);
  } finally {
    e.corriendo = false;
  }
  return enviados;
}

async function revisarOrganizacion(organizationId: string, config: ConfigResenas, ahora: Date): Promise<number> {
  if (!config.enlace) return 0;
  const db = getDb();
  const [ajustes] = await db
    .select({ timezone: schema.calendarSettings.timezone })
    .from(schema.calendarSettings)
    .where(scoped(schema.calendarSettings.organizationId, organizationId))
    .limit(1);
  if (!esHoraDeEscribir(ahora, ajustes?.timezone ?? "America/Mexico_City")) return 0;

  const citas = await db
    .select({
      bookingId: schema.booking.id,
      contactId: schema.booking.contactId,
      citaEn: schema.booking.scheduledAt,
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
        eq(schema.booking.status, "realizada"),
        eq(schema.booking.isTest, false),
        isNotNull(schema.booking.contactId),
        eq(schema.contact.channel, "whatsapp"),
        gte(schema.booking.scheduledAt, new Date(ahora.getTime() - GRACIA_DIAS * DIA_MS)),
        lte(schema.booking.scheduledAt, ahora)
      )
    )
    .orderBy(desc(schema.booking.scheduledAt));

  let enviados = 0;
  for (const c of citas) {
    const contactId = c.contactId!;
    // De uno en uno: si a este cliente ya se le preguntó (por esta u otra cita), no se repite.
    if (preguntadoHacePoco(await ultimaPregunta(organizationId, contactId), ahora, config.diasEntre)) continue;
    const id = await apartarEnvio(
      {
        organizationId,
        bookingId: c.bookingId,
        contactId,
        citaEn: c.citaEn,
        contacto: c.contacto ?? "",
        barbero: c.barbero,
      },
      ahora
    );
    if (!id) continue; // ya se le preguntó por esta cita, o todavía no toca reintentar
    const r = await preguntar(organizationId, config, contactId, id, {
      nombre: primerNombre(c.contacto),
      barbero: c.barbero,
      servicio: c.servicio,
    });
    await cerrarEnvio(id, r, ahora);
    if (r.estado === "enviado") enviados += 1;
  }
  return enviados;
}

function ventanaCerrada(err: unknown): boolean {
  return err instanceof SendError && err.code === "window_closed";
}

async function preguntar(
  organizationId: string,
  config: ConfigResenas,
  contactId: string,
  envioId: string,
  valores: ValoresResena
): Promise<ResultadoAviso> {
  const conversationId = await chatDeWhatsapp(organizationId, contactId);
  const conPlantilla = () =>
    mandarPlantilla({
      organizationId,
      contactId,
      conversationId,
      plantillaId: config.plantillaId,
      variables: armarVariables(config.variables, valores),
    });
  if (!conversationId) return conPlantilla();

  const pregunta = armarTexto(config.textoPregunta, valores);
  try {
    await sendLista({
      organizationId,
      conversationId,
      cuerpo: pregunta,
      boton: "Calificar",
      filas: filasDeLista(envioId),
      textoEnHilo: textoEnHilo(pregunta),
    });
    return enviado("Lista del 1 al 5 (ventana abierta)");
  } catch (err) {
    if (ventanaCerrada(err)) return conPlantilla();
    if (!rechazadoPorMeta(err)) return fallido(err);
    console.warn("[resenas] sin lista:", err instanceof Error ? err.message : err);
  }
  // Meta no aceptó la lista: la misma pregunta, pidiendo un número.
  try {
    await sendText({ organizationId, conversationId, text: `${pregunta} Contesta con un número del 1 al 5.` });
    return enviado("Texto (ventana abierta)");
  } catch (err) {
    return ventanaCerrada(err) ? conPlantilla() : fallido(err);
  }
}
