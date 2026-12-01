import { and, eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  armarTexto,
  fechaYHora,
  notaDeRespuesta,
  primerNombre,
  respuestaDeBotonViejo,
  type AccionCita,
} from "@/lib/recordatorios";
import { BookingError, cancelBooking } from "@/server/agenda/service";
import { despachoActivo } from "@/server/brains/config";
import { publish } from "@/server/events/bus";
import { sendText } from "@/server/inbox/send";
import { anotarRespuesta, apartarRespuesta, envioPorId, leerConfig } from "./store";

/**
 * Módulo de la agencia — lo que pasa cuando el cliente toca un botón del
 * recordatorio:
 *
 * - Confirmo: queda anotado en la cita y se le agradece.
 * - Cancelar: se cancela la cita (libera el horario y la reunión) y se le avisa.
 * - Reagendar: queda anotado; si el agente (Nea) atiende esa conversación, él
 *   sigue la plática (se le despacha el mensaje); si no, el CRM contesta con el
 *   texto del dueño y una persona lo ve en la bandeja.
 *
 * Barbería — Confirmo y Cancelar solo valen para la hora que decía ese
 * recordatorio: si la cita se movió, se cerró o ya pasó, se le explica y no se
 * cambia nada.
 *
 * Nunca lanza: un fallo aquí no puede tumbar el webhook de Meta.
 */
export async function atenderBotonDeCita(input: {
  organizationId: string;
  waMessageId: string;
  conversationId: string;
  contactId: string;
  boton: { accion: AccionCita; envioId: string };
}): Promise<void> {
  const { organizationId, boton } = input;
  try {
    const envio = await envioPorId(organizationId, boton.envioId);
    if (!envio) return;

    // Un reintento de Meta con el mismo toque no se atiende dos veces.
    const libre = await apartarRespuesta({
      organizationId,
      waMessageId: input.waMessageId,
      envioId: envio.id,
      accion: boton.accion,
    });
    if (!libre) return;

    const db = getDb();
    const leerCita = () =>
      db
        .select()
        .from(schema.booking)
        .where(scoped(schema.booking.organizationId, organizationId, eq(schema.booking.id, envio.bookingId)))
        .limit(1);
    const [booking] = await leerCita();
    // El botón tiene que ser de una cita de ESTE contacto.
    if (!booking || booking.contactId !== input.contactId) return;

    const [contacto] = await db
      .select({ name: schema.contact.name })
      .from(schema.contact)
      .where(eq(schema.contact.id, input.contactId))
      .limit(1);
    // Barbería: con quién y de qué, para {barbero} y {servicio} en la respuesta.
    const [barbero] = booking.barberoId
      ? await db
          .select({ name: schema.barbero.name })
          .from(schema.barbero)
          .where(eq(schema.barbero.id, booking.barberoId))
          .limit(1)
      : [];
    const [servicio] = booking.servicioId
      ? await db
          .select({ name: schema.servicio.name })
          .from(schema.servicio)
          .where(eq(schema.servicio.id, booking.servicioId))
          .limit(1)
      : [];
    const [ajustes] = await db
      .select({ timezone: schema.calendarSettings.timezone })
      .from(schema.calendarSettings)
      .where(eq(schema.calendarSettings.organizationId, organizationId))
      .limit(1);
    const zona = ajustes?.timezone ?? "America/Mexico_City";
    const config = await leerConfig(organizationId);
    const valores = {
      nombre: primerNombre(contacto?.name),
      ...fechaYHora(booking.scheduledAt, zona),
      enlace: booking.meetingLink,
      barbero: barbero?.name ?? null,
      servicio: servicio?.name ?? null,
    };
    const contestar = (texto: string) =>
      sendText({ organizationId, conversationId: input.conversationId, text: armarTexto(texto, valores) });

    const viejo = respuestaDeBotonViejo(booking, envio.citaEn, new Date());
    if (viejo && boton.accion !== "reagendar") {
      await contestar(viejo);
      return;
    }

    /**
     * Agrega la nota si la cita sigue como la vio el cliente (misma hora y
     * estado). Se suma en la base: no pisa otra nota que entre a la vez.
     */
    const anotar = async (estado: "agendada" | "cancelada"): Promise<boolean> => {
      const ahora = fechaYHora(new Date(), zona);
      const nota = notaDeRespuesta(boton.accion, `${ahora.fecha}, ${ahora.hora}`);
      const filas = await db
        .update(schema.booking)
        .set({
          notes: sql`concat_ws(chr(10), nullif(${schema.booking.notes}, ''), ${nota}::text)`,
          updatedAt: new Date(),
        })
        .where(
          scoped(
            schema.booking.organizationId,
            organizationId,
            and(
              eq(schema.booking.id, booking.id),
              eq(schema.booking.status, estado),
              eq(schema.booking.scheduledAt, envio.citaEn)
            )
          )
        )
        .returning({ id: schema.booking.id });
      if (!filas.length) return false;
      await anotarRespuesta(envio.id, boton.accion);
      publish(organizationId, { type: "booking.updated", data: { bookingId: booking.id } });
      return true;
    };
    /** La cita cambió justo mientras se atendía el botón. */
    const explicarCambio = async () => {
      const [actual] = await leerCita();
      const cancelada = actual?.status === "cancelada";
      await contestar(
        cancelada
          ? "Esa cita ya estaba cancelada. Si quieres agendar otra, escríbenos por aquí."
          : "Tu cita acaba de cambiar, así que no hicimos nada con ese botón. Escríbenos por aquí y te ayudamos."
      );
    };
    // Tocar dos veces lo mismo no repite la nota.
    const yaAnotada = envio.respuesta === boton.accion;

    if (boton.accion === "confirmo") {
      if (!yaAnotada && !(await anotar("agendada"))) return await explicarCambio();
      await contestar(config.textoConfirmo);
    } else if (boton.accion === "cancelo") {
      const cancelada = await cancelBooking({
        organizationId,
        bookingId: booking.id,
        siSigueA: envio.citaEn,
      }).catch((err: unknown) => {
        if (err instanceof BookingError) return null;
        throw err;
      });
      if (!cancelada) return await explicarCambio();
      await anotar("cancelada");
      await contestar(config.textoCancelo);
    } else {
      // Un recordatorio viejo no deja nota en la cita de ahora.
      if (!viejo && !yaAnotada) await anotar("agendada");
      if (!(await cerebroAtiende(organizationId, input.conversationId))) {
        await contestar(config.textoReagendar);
      }
    }
  } catch (err) {
    console.warn(
      `[recordatorios] no se atendió el botón ${boton.accion} (${input.waMessageId}):`,
      err instanceof Error ? err.message : err
    );
  }
}

/** Las mismas condiciones del despacho: si se cumplen, el agente recibe «Reagendar» y contesta él. */
async function cerebroAtiende(organizationId: string, conversationId: string): Promise<boolean> {
  if (!despachoActivo()) return false;
  const db = getDb();
  const [conv] = await db
    .select({
      aiEnabled: schema.conversation.aiEnabled,
      handoffAt: schema.conversation.handoffAt,
      isTest: schema.conversation.isTest,
    })
    .from(schema.conversation)
    .where(and(eq(schema.conversation.id, conversationId), eq(schema.conversation.organizationId, organizationId)))
    .limit(1);
  if (!conv || !conv.aiEnabled || conv.handoffAt || conv.isTest) return false;
  const [perfil] = await db
    .select({ enabled: schema.agentProfile.enabled })
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, organizationId))
    .limit(1);
  return Boolean(perfil?.enabled);
}
