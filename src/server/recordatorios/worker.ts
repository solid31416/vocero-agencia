import { eq, gt, isNotNull, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  armarTexto,
  avisosVencidos,
  BOTONES_CITA,
  fechaYHora,
  idBotonCita,
  textoConBotones,
  primerNombre,
  variablesPlantilla,
  type ConfigRecordatorios,
} from "@/lib/recordatorios";
import {
  chatDeWhatsapp,
  enviado,
  fallido,
  mandarPlantilla,
  rechazadoPorMeta,
  type ResultadoAviso,
} from "@/server/barberia/avisos";
import { sendBotones, sendText, SendError } from "@/server/inbox/send";
import { recordatoriosEnabled } from "./flag";
import { apartarEnvio, cerrarEnvio, configsActivas } from "./store";

/**
 * Módulo de la agencia — el revisor de recordatorios. Cada minuto, en el mismo
 * proceso (como el despacho al cerebro: sin colas externas), busca las citas
 * con un aviso vencido y lo manda por la conversación del cliente.
 *
 * - Ventana de 24 h abierta → el texto del dueño.
 * - Cerrada → la plantilla aprobada que eligió; sin plantilla, se omite y
 *   queda anotado por qué. Quien no tiene conversación también la recibe.
 * - Barbería: si es seguro que no salió, se intenta otra vez (máximo 3, dentro
 *   de los 30 minutos de gracia). Si quizá salió, no se repite.
 * - Nunca citas de prueba (Laboratorio), bloqueos ni canceladas.
 * - Un fallo aquí jamás tumba nada: se anota en la bitácora del aviso.
 */

const INTERVALO_MS = 60_000;

type Estado = { timer: ReturnType<typeof setInterval> | null; corriendo: boolean };
const g = globalThis as unknown as { __voceroRecordatorios?: Estado };
function estado(): Estado {
  g.__voceroRecordatorios ??= { timer: null, corriendo: false };
  return g.__voceroRecordatorios;
}

export function iniciarRecordatorios(): void {
  if (!recordatoriosEnabled()) return;
  const e = estado();
  if (e.timer) return;
  e.timer = setInterval(() => void tandaRecordatorios(), INTERVALO_MS);
  e.timer.unref?.();
  console.log("[recordatorios] revisor encendido (cada minuto)");
}

/** Una pasada. Exportada para las pruebas y para correrla a mano. */
export async function tandaRecordatorios(ahora = new Date()): Promise<number> {
  const e = estado();
  if (e.corriendo) return 0;
  e.corriendo = true;
  let enviados = 0;
  try {
    for (const { organizationId, config } of await configsActivas()) {
      enviados += await revisarOrganizacion(organizationId, config, ahora).catch((err) => {
        console.error(`[recordatorios] ${organizationId}:`, err);
        return 0;
      });
    }
  } catch (err) {
    console.error("[recordatorios] la tanda falló:", err);
  } finally {
    e.corriendo = false;
  }
  return enviados;
}

async function revisarOrganizacion(
  organizationId: string,
  config: ConfigRecordatorios,
  ahora: Date
): Promise<number> {
  const db = getDb();
  const mayor = Math.max(...config.avisos);
  const hasta = new Date(ahora.getTime() + mayor * 60_000);

  const citas = await db
    .select({
      booking: schema.booking,
      contacto: schema.contact.name,
      // Barbería: con quién y de qué, para {barbero} y {servicio}.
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
        eq(schema.booking.status, "agendada"),
        eq(schema.booking.isTest, false),
        isNotNull(schema.booking.contactId),
        gt(schema.booking.scheduledAt, ahora),
        lte(schema.booking.scheduledAt, hasta)
      )
    );
  if (!citas.length) return 0;

  const [ajustes] = await db
    .select({ timezone: schema.calendarSettings.timezone })
    .from(schema.calendarSettings)
    .where(scoped(schema.calendarSettings.organizationId, organizationId))
    .limit(1);
  const zona = ajustes?.timezone ?? "America/Mexico_City";

  let enviados = 0;
  for (const { booking, contacto, barbero, servicio } of citas) {
    for (const minutos of avisosVencidos(ahora, booking.scheduledAt, config.avisos)) {
      const id = await apartarEnvio(
        {
          organizationId,
          bookingId: booking.id,
          citaEn: booking.scheduledAt,
          minutos,
          contacto: contacto ?? "",
        },
        ahora
      );
      if (!id) continue; // ya salió, lo está mandando otra pasada o todavía no toca reintentar
      const r = await mandar(organizationId, config, booking, contacto, zona, id, {
        barbero,
        servicio,
      });
      await cerrarEnvio(id, r, ahora);
      if (r.estado === "enviado") enviados += 1;
    }
  }
  return enviados;
}

async function mandar(
  organizationId: string,
  config: ConfigRecordatorios,
  booking: typeof schema.booking.$inferSelect,
  contacto: string | null,
  zona: string,
  envioId: string,
  cita: { barbero: string | null; servicio: string | null } = { barbero: null, servicio: null }
): Promise<ResultadoAviso> {
  const valores = {
    nombre: primerNombre(contacto),
    ...fechaYHora(booking.scheduledAt, zona),
    enlace: booking.meetingLink,
    barbero: cita.barbero,
    servicio: cita.servicio,
  };

  const conversacion = await conversacionDe(organizationId, booking);
  const conPlantilla = () =>
    mandarPlantilla({
      organizationId,
      contactId: booking.contactId,
      conversationId: conversacion?.id ?? null,
      plantillaId: config.plantillaId,
      variables: variablesPlantilla(valores),
    });
  if (!conversacion) return conPlantilla();
  const conversationId = conversacion.id;

  const texto = armarTexto(config.texto, valores);

  // Con botones: Confirmo / Reagendar / Cancelar. Si el canal no los tiene o
  // Meta los rechaza, sale el mismo texto sin botones; con la ventana cerrada,
  // la plantilla. Si no se sabe si salieron, no se manda nada más.
  if (config.botones && conversacion.channel === "whatsapp") {
    try {
      await sendBotones({
        organizationId,
        conversationId,
        cuerpo: texto,
        botones: BOTONES_CITA.map((b) => ({ id: idBotonCita(b.accion, envioId), titulo: b.titulo })),
        textoEnHilo: textoConBotones(texto),
      });
      return enviado("Con botones (ventana abierta)");
    } catch (err) {
      if (ventanaCerrada(err)) return conPlantilla();
      if (!rechazadoPorMeta(err)) return fallido(err);
      console.warn("[recordatorios] sin botones:", err instanceof Error ? err.message : err);
    }
  }

  try {
    await sendText({ organizationId, conversationId, text: texto });
    return enviado("Texto (ventana abierta)");
  } catch (err) {
    return ventanaCerrada(err) ? conPlantilla() : fallido(err);
  }
}

function ventanaCerrada(err: unknown): boolean {
  return err instanceof SendError && err.code === "window_closed";
}

/** La conversación de la cita; si no quedó ligada, la más reciente del contacto. */
async function conversacionDe(
  organizationId: string,
  booking: typeof schema.booking.$inferSelect
): Promise<{ id: string; channel: string } | null> {
  if (booking.conversationId) {
    const [c] = await getDb()
      .select({
        id: schema.conversation.id,
        channel: schema.conversation.channel,
        isTest: schema.conversation.isTest,
      })
      .from(schema.conversation)
      .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.id, booking.conversationId)))
      .limit(1);
    if (c && !c.isTest) return { id: c.id, channel: c.channel };
  }
  if (!booking.contactId) return null;
  const id = await chatDeWhatsapp(organizationId, booking.contactId);
  return id ? { id, channel: "whatsapp" } : null;
}
