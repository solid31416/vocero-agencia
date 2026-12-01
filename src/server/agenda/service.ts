import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { labelInTz } from "@/lib/time/slots";
import { CONNECTOR_META, type ConnectorId } from "@/lib/agenda-connectors";
import {
  computeAvailability,
  findSlot,
  type AvailableSlot,
} from "@/server/agenda/availability";
import { labelConBarbero } from "@/server/agenda/etiqueta";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";
import { listBarberos } from "@/server/agenda/barberos";
import { etiquetaDeCita } from "@/server/agenda/context";
import {
  clavePersona,
  notasConPersona,
  personaDeNotas,
} from "@/server/barberia/para-quien";
import { notasDeCancelada, notasDeReabierta } from "@/server/barberia/cancelacion";
import {
  clearOffers,
  findOffered,
  getOffers,
  replaceOffers,
  type OfferedSlot,
} from "@/server/agenda/offers";
import {
  bindConnector,
  markConnectorAuthError,
} from "@/server/agenda/connectors";
import { ConnectorError } from "@/server/agenda/connectors/types";
import { moveLeadToStage } from "@/server/leads/stage-history";
import { publish } from "@/server/events/bus";

/**
 * 015 — Ciclo de vida de la cita y las dos reglas INNEGOCIABLES:
 *
 *  1. Quien conduce la conversación (agente in-process o cerebro externo) solo
 *     puede reservar un instante que ya se ofreció a ESA conversación
 *     (`offered_slot`, comparación por epoch exacto).
 *  2. Al confirmar se re-valida el hueco y la base lo cierra con su índice
 *     único parcial; si se ocupó, se responde `slot_taken` con alternativas
 *     frescas y NO se crea nada. Nunca se confirma una reserva que no se creó.
 *
 * Barbería — y una tercera: quien conduce la conversación aparta UNA cita por
 * venir por persona. Si ya hay una, otra exige decir para quién es y que el
 * cliente haya visto ese horario antes de aceptarlo. Un segundo «sí» del
 * cliente no la duplica, diga lo que diga el modelo.
 *
 * Y una regla de honestidad: la entrega de la reunión (el conector) corre
 * DESPUÉS de escribir la verdad del CRM y es best-effort. Si el proveedor está
 * caído, la cita se crea igual con el enlace pendiente — un tercero no puede
 * costarnos la conversión, ni hacernos prometer un enlace que no existe.
 */

export type BookingErrorCode =
  | "slot_taken"
  | "slot_not_offered"
  | "already_booked"
  | "which_booking"
  | "booking_changed"
  | "offer_not_seen"
  | "affects_bookings"
  | "not_found"
  | "invalid";

export class BookingError extends Error {
  code: BookingErrorCode;
  /**
   * Horarios para re-ofrecer. En `slot_taken` son alternativas frescas YA
   * registradas como la nueva oferta de la conversación; en `slot_not_offered`
   * es lo que sí se había ofrecido.
   */
  slots: OfferedSlot[];
  /** Barbería — las citas que ya tiene: `already_booked`, `which_booking`, `booking_changed` y `affects_bookings`. */
  bookings: CitaPorVenir[];

  constructor(
    code: BookingErrorCode,
    message: string,
    slots: OfferedSlot[] = [],
    bookings: CitaPorVenir[] = []
  ) {
    super(message);
    this.name = "BookingError";
    this.code = code;
    this.slots = slots;
    this.bookings = bookings;
  }
}

/** Barbería — una cita por venir, como se le dice al cliente. */
export type CitaPorVenir = {
  startUtc: string;
  label: string;
  /** `null`: la del propio cliente. */
  paraQuien: string | null;
  /** De quién es. Solo para el equipo (`affects_bookings`), nunca para el agente. */
  cliente?: string;
};

type BookingRow = typeof schema.booking.$inferSelect;

export type BookingResult = {
  booking: BookingRow;
  meetingLink: string | null;
  linkPending: boolean;
  label: string;
};

/** Cuántas alternativas se devuelven cuando el hueco se ocupó. */
const FRESH_ALTERNATIVES = 3;

export async function createSessionBooking(input: {
  organizationId: string;
  startUtc: string;
  source: "manual" | "ai";
  /** Obligatoria en el camino conversacional; de ella sale el contacto. */
  conversationId?: string | null;
  /** Camino manual del operador. */
  contactId?: string | null;
  notes?: string | null;
  /**
   * true ⇒ exige que el instante figure entre los ofrecidos a la conversación
   * (agente/bot). El operador elige de la disponibilidad que está viendo, así
   * que reserva sin oferta previa.
   */
  requireOffer: boolean;
  /**
   * Barbería — con quién. Ausente/null ⇒ con cualquiera que esté libre o, si
   * lo reserva el agente, con quien se ofreció ese horario. Si el agente dice
   * otro, manda el calendario: la HORA tiene que haberse ofrecido y ese
   * barbero, estar libre (`findSlot`, abajo).
   */
  barberoId?: string | null;
  servicioId?: string | null;
  /** Barbería — para quién es, si lo dijo el agente (ver `para-quien.ts`). */
  paraQuien?: string | null;
  /** Barbería — la agenda el equipo desde la pantalla (ver `desdeCuando`). */
  delPersonal?: boolean;
  now?: Date;
}): Promise<BookingResult> {
  const db = getDb();
  const settings = await getSettings(input.organizationId);
  let barberoId = input.barberoId ?? null;

  if (Number.isNaN(Date.parse(input.startUtc))) {
    throw new BookingError("invalid", "Instante inválido");
  }

  // Contexto de la conversación: contacto y si es del Laboratorio.
  let isTest = false;
  let contactId = input.contactId ?? null;
  let contactName = "";
  let ultimoDelCliente: Date | null = null;
  if (input.conversationId) {
    const rows = await db
      .select({
        contactId: schema.conversation.contactId,
        isTest: schema.conversation.isTest,
        lastInboundAt: schema.conversation.lastInboundAt,
      })
      .from(schema.conversation)
      .where(
        scoped(
          schema.conversation.organizationId,
          input.organizationId,
          eq(schema.conversation.id, input.conversationId)
        )
      )
      .limit(1);
    const conv = rows[0];
    if (!conv) throw new BookingError("not_found", "Conversación no encontrada");
    isTest = conv.isTest;
    ultimoDelCliente = conv.lastInboundAt;
    contactId = contactId ?? conv.contactId;
  }

  if (!contactId) {
    throw new BookingError("invalid", "La cita necesita un contacto");
  }
  contactName = await getContactName(input.organizationId, contactId);

  // REGLA 1: solo se reserva lo que se ofreció.
  if (input.requireOffer) {
    if (!input.conversationId) {
      throw new BookingError(
        "invalid",
        "Se necesita la conversación para validar la oferta"
      );
    }

    // REGLA 3: una por persona. Va primero: si ya la tiene, da igual el horario.
    const suyas = await citasPorVenir({
      organizationId: input.organizationId,
      conversationId: input.conversationId,
      contactId,
      isTest,
      now: input.now ?? new Date(),
    });
    if (suyas.length > 0) {
      const persona = input.paraQuien
        ? clavePersona(input.paraQuien, contactName)
        : null;
      const repetidas =
        persona === null ? suyas : suyas.filter((c) => personaDe(c, contactName) === persona);
      if (repetidas.length > 0) {
        throw new BookingError(
          "already_booked",
          "Ya hay una cita por venir; no se apartó otra",
          [],
          await describeCitas(input.organizationId, repetidas, settings, input.now)
        );
      }
    }

    const offers = await getOffers(input.organizationId, input.conversationId);
    const ofrecido = findOffered(offers, input.startUtc);
    if (!ofrecido) {
      throw new BookingError(
        "slot_not_offered",
        "Ese horario no se ofreció en esta conversación",
        offers
      );
    }
    // La segunda cita solo sale de un horario que el cliente ya vio: ofrecido
    // antes de su último mensaje, no en este mismo turno.
    if (
      suyas.length > 0 &&
      !(ultimoDelCliente && ofrecido.offeredAt.getTime() < ultimoDelCliente.getTime())
    ) {
      throw new BookingError(
        "offer_not_seen",
        "El cliente todavía no ha visto ese horario para la otra cita",
        offers
      );
    }
    barberoId = barberoId ?? ofrecido.barberoId ?? null;
  }

  // REGLA 2 (primera mitad): el hueco debe seguir libre AHORA.
  const slot = await findSlot(input.organizationId, input.startUtc, {
    now: input.now,
    settings,
    barberoId,
    delPersonal: input.delPersonal,
  });
  if (!slot) {
    throw new BookingError(
      "slot_taken",
      "Ese horario ya no está disponible",
      await refreshOffer(input.organizationId, input.conversationId, {
        now: input.now,
        barberoId,
      })
    );
  }

  const leadRows = await db
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        input.organizationId,
        eq(schema.lead.contactId, contactId)
      )
    )
    .limit(1);

  let booking: BookingRow;
  try {
    const inserted = await db
      .insert(schema.booking)
      .values({
        id: newId("booking"),
        organizationId: input.organizationId,
        kind: "session",
        source: input.source === "ai" ? "ai" : "manual",
        contactId,
        conversationId: input.conversationId ?? null,
        leadId: leadRows[0]?.id ?? null,
        scheduledAt: new Date(slot.startUtc),
        durationMinutes: settings.slotMinutes,
        // Copia histórica: si el negocio cambia de conector, esta cita conserva
        // el que le tocó y sigue hablando con él al moverse o cancelarse.
        connector: settings.connector,
        isTest,
        notes: notasConPersona(input.notes, input.paraQuien, contactName),
        barberoId: slot.agenda?.id ?? null,
        servicioId: input.servicioId ?? null,
      })
      .returning();
    booking = inserted[0]!;
  } catch (err) {
    // REGLA 2 (segunda mitad): la llave única cierra la carrera exacta. Dos
    // confirmaciones simultáneas del mismo instante — la perdedora sale por
    // aquí, sin cita creada.
    if (isUniqueViolation(err)) {
      throw new BookingError(
        "slot_taken",
        "Ese horario acaba de ocuparse",
        await refreshOffer(input.organizationId, input.conversationId, {
          now: input.now,
          barberoId,
        })
      );
    }
    throw err;
  }

  // La oferta cumplió su propósito.
  if (input.conversationId) {
    await clearOffers(input.organizationId, input.conversationId).catch(
      (err) => {
        console.warn(`[agenda] no pude limpiar la oferta: ${err}`);
      }
    );
  }

  // Efectos secundarios: ninguno puede revertir la cita.
  const delivered = await deliverMeeting(booking, settings, contactName);
  await advanceLeadStage(
    input.organizationId,
    contactId,
    input.source === "ai" ? "bot" : "dueno"
  ).catch((err) => {
    console.warn(`[agenda] avance de etapa falló: ${err}`);
  });

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: delivered.id },
  });

  return {
    booking: delivered,
    meetingLink: delivered.meetingLink,
    linkPending: delivered.linkPending,
    label: labelConBarbero(labelInTz(slot.startUtc, settings.timezone), slot.agenda),
  };
}

export async function createBlock(input: {
  organizationId: string;
  startUtc: string;
  durationMinutes: number;
  notes?: string | null;
  /** Barbería — bloquea solo a este barbero; null ⇒ a toda la barbería. */
  barberoId?: string | null;
  /**
   * Barbería — false ⇒ si hay citas en ese horario no bloquea y las devuelve
   * (`affects_bookings`). Nunca las mueve ni las cancela.
   */
  aunqueHayaCitas?: boolean;
}): Promise<BookingRow> {
  if (Number.isNaN(Date.parse(input.startUtc))) {
    throw new BookingError("invalid", "Instante inválido");
  }
  if (input.aunqueHayaCitas === false) {
    await avisarSiHayCitas(input.organizationId, {
      inicio: new Date(input.startUtc),
      minutos: input.durationMinutes,
      barberoId: input.barberoId ?? null,
    });
  }
  const db = getDb();
  try {
    const inserted = await db
      .insert(schema.booking)
      .values({
        id: newId("booking"),
        organizationId: input.organizationId,
        kind: "block",
        source: "manual",
        scheduledAt: new Date(input.startUtc),
        durationMinutes: input.durationMinutes,
        notes: input.notes ?? null,
        barberoId: input.barberoId ?? null,
      })
      .returning();
    const block = inserted[0]!;
    publish(input.organizationId, {
      type: "booking.updated",
      data: { bookingId: block.id },
    });
    return block;
  } catch (err) {
    if (isUniqueViolation(err)) throw new BookingError("slot_taken", MISMA_HORA);
    throw err;
  }
}

/** El candado de la base: una sola cosa por barbero a una misma hora exacta. */
const MISMA_HORA =
  "Justo a esa hora empieza otra cita o bloqueo de esa agenda. Muévelo primero o elige otra hora de inicio.";

/** Cuánto antes pudo empezar algo que todavía ocupa el horario (un bloqueo dura hasta 10 h). */
const ANTES_MS = 24 * 3_600_000;

type Tramo = {
  inicio: Date;
  minutos: number;
  /** null ⇒ toda la barbería: choca con cualquiera. */
  barberoId: string | null;
  /** La propia cita o el propio bloqueo no choca consigo mismo. */
  exceptoId?: string;
};

/** Barbería — lo real que ocupa agenda y se traslapa con un tramo, por hora. */
async function enElMismoTramo(organizationId: string, tramo: Tramo): Promise<BookingRow[]> {
  const desde = tramo.inicio.getTime();
  const hasta = desde + tramo.minutos * 60_000;
  const filas = await getDb()
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          inArray(schema.booking.status, ["agendada", "realizada"]),
          eq(schema.booking.isTest, false),
          gte(schema.booking.scheduledAt, new Date(desde - ANTES_MS)),
          lt(schema.booking.scheduledAt, new Date(hasta))
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt));
  return filas.filter(
    (f) =>
      f.id !== tramo.exceptoId &&
      f.scheduledAt.getTime() + f.durationMinutes * 60_000 > desde &&
      (tramo.barberoId === null || f.barberoId === null || f.barberoId === tramo.barberoId)
  );
}

/** Antes de bloquear: si hay citas agendadas ahí, se dice cuáles y no se guarda. */
async function avisarSiHayCitas(organizationId: string, tramo: Tramo): Promise<void> {
  const citas = (await enElMismoTramo(organizationId, tramo)).filter(
    (f) => f.kind === "session" && f.status === "agendada"
  );
  if (citas.length === 0) return;
  const dichas = await describeCitas(organizationId, citas, await getSettings(organizationId));
  const ids = [...new Set(citas.flatMap((c) => (c.contactId ? [c.contactId] : [])))];
  const nombres = new Map<string, string>(
    ids.length === 0
      ? []
      : (
          await getDb()
            .select({ id: schema.contact.id, name: schema.contact.name })
            .from(schema.contact)
            .where(scoped(schema.contact.organizationId, organizationId, inArray(schema.contact.id, ids)))
        ).map((c) => [c.id, c.name] as const)
  );
  throw new BookingError(
    "affects_bookings",
    citas.length === 1
      ? "Hay una cita en ese horario. El bloqueo no la mueve ni la cancela."
      : `Hay ${citas.length} citas en ese horario. El bloqueo no las mueve ni las cancela.`,
    [],
    dichas.map((d, i) => ({ ...d, cliente: nombres.get(citas[i]?.contactId ?? "") || "Sin cliente" }))
  );
}

/**
 * Barbería — un bloqueo se mueve a cualquier hora: no es un turno. Conserva su
 * duración y de quién es (null sigue siendo toda la barbería).
 */
async function moverBloqueo(
  bloqueo: BookingRow,
  input: { startUtc: string; aunqueHayaCitas?: boolean },
  settings: CalendarSettings
): Promise<BookingResult> {
  const inicio = new Date(input.startUtc);
  if (Number.isNaN(inicio.getTime())) throw new BookingError("invalid", "Instante inválido");
  if (input.aunqueHayaCitas === false) {
    await avisarSiHayCitas(bloqueo.organizationId, {
      inicio,
      minutos: bloqueo.durationMinutes,
      barberoId: bloqueo.barberoId,
      exceptoId: bloqueo.id,
    });
  }
  const next = await moverFila(bloqueo, { scheduledAt: inicio }, MISMA_HORA);
  publish(bloqueo.organizationId, { type: "booking.updated", data: { bookingId: next.id } });
  return {
    booking: next,
    meetingLink: next.meetingLink,
    linkPending: next.linkPending,
    label: labelInTz(inicio.toISOString(), settings.timezone),
  };
}

/** Cambia la hora (y el barbero) solo si sigue agendada al guardar. */
async function moverFila(
  fila: BookingRow,
  cambios: { scheduledAt: Date; barberoId?: string | null },
  siChoca: string
): Promise<BookingRow> {
  try {
    const [next] = await getDb()
      .update(schema.booking)
      .set({ ...cambios, updatedAt: new Date() })
      .where(
        scoped(
          schema.booking.organizationId,
          fila.organizationId,
          and(eq(schema.booking.id, fila.id), eq(schema.booking.status, "agendada"))
        )
      )
      .returning();
    if (!next) throw new BookingError("booking_changed", CAMBIO);
    return next;
  } catch (err) {
    if (isUniqueViolation(err)) throw new BookingError("slot_taken", siChoca);
    throw err;
  }
}

const CAMBIO = "Esta cita cambió mientras la tenías abierta. Revísala y vuelve a intentarlo.";

export async function rescheduleBooking(input: {
  organizationId: string;
  bookingId: string;
  startUtc: string;
  /**
   * Barbería — con quién queda. Ausente ⇒ con el mismo barbero de la cita;
   * null ⇒ con cualquiera que esté libre.
   */
  barberoId?: string | null;
  /** Barbería — la mueve el equipo desde la pantalla (ver `desdeCuando`). */
  delPersonal?: boolean;
  /** Barbería — solo bloqueos: igual que en `createBlock`. */
  aunqueHayaCitas?: boolean;
  now?: Date;
}): Promise<BookingResult> {
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.status === "cancelada") {
    throw new BookingError("invalid", "La cita está cancelada");
  }
  if (booking.status !== "agendada") {
    throw new BookingError("invalid", "Esta cita ya se cerró. Deshazlo primero para moverla.");
  }

  const settings = await getSettings(input.organizationId);
  if (booking.kind === "block") return moverBloqueo(booking, input, settings);

  // excludeBookingId: la propia cita no debe bloquearse a sí misma.
  const slot = await findSlot(input.organizationId, input.startUtc, {
    excludeBookingId: booking.id,
    now: input.now,
    settings,
    barberoId: input.barberoId !== undefined ? input.barberoId : booking.barberoId,
    delPersonal: input.delPersonal,
  });
  if (!slot) {
    throw new BookingError("slot_taken", "Ese horario ya no está disponible");
  }

  const next = await moverFila(
    booking,
    {
      scheduledAt: new Date(slot.startUtc),
      barberoId: slot.agenda ? slot.agenda.id : booking.barberoId,
    },
    "Ese horario acaba de ocuparse"
  );

  // Mover la reunión en el proveedor conserva el enlace: es la MISMA reunión,
  // en otra hora. Un fallo aquí no deshace nada — el enlace anterior sigue
  // sirviendo en la práctica.
  await withConnector(next, settings, async (conn, externalRef) => {
    await conn.updateMeeting(externalRef, {
      startUtc: slot.startUtc,
      durationMinutes: next.durationMinutes,
      timezone: settings.timezone,
    });
  });

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: next.id },
  });
  return {
    booking: next,
    meetingLink: next.meetingLink,
    linkPending: next.linkPending,
    label: labelConBarbero(labelInTz(slot.startUtc, settings.timezone), slot.agenda),
  };
}

/**
 * Reprograma la PRÓXIMA cita activa de la conversación. Es el camino del
 * agente: mover una cita no debería obligar a pausar la IA y pasarle el
 * problema a un humano.
 *
 * Barbería — si hay varias (la suya y la de su hijo), hay que decir cuál.
 * Mover la primera sin preguntar podría cambiar la de otra persona.
 */
export async function rescheduleForConversation(input: {
  organizationId: string;
  conversationId: string;
  startUtc: string;
  /** Barbería — con quién queda; sin él, con quien se ofreció ese horario. */
  barberoId?: string | null;
  /** Barbería — para quién es la que se mueve. */
  paraQuien?: string | null;
  now?: Date;
}): Promise<BookingResult> {
  const now = input.now ?? new Date();
  const conv = await conversacionDe(input.organizationId, input.conversationId);

  // Mismas reglas que al crear: el instante nuevo tiene que haberse ofrecido.
  const offers = await getOffers(input.organizationId, input.conversationId);
  const ofrecido = findOffered(offers, input.startUtc);
  if (!ofrecido) {
    throw new BookingError(
      "slot_not_offered",
      "Ese horario no se ofreció en esta conversación",
      offers
    );
  }

  const suyas = await citasPorVenir({
    organizationId: input.organizationId,
    conversationId: input.conversationId,
    contactId: conv.contactId,
    isTest: conv.isTest,
    now,
  });
  const target = await elegirCita(suyas, { ...input, contactId: conv.contactId, now });

  // Barbería: con quien pidió el cliente o, si no dijo, con quien se ofreció.
  const barberoId = input.barberoId ?? ofrecido.barberoId;
  const result = await rescheduleBooking({
    organizationId: input.organizationId,
    bookingId: target.id,
    startUtc: input.startUtc,
    ...(barberoId ? { barberoId } : {}),
    now: input.now,
  }).catch(async (err: unknown) => {
    // Como al crear: si no se puede, van horarios de ese mismo barbero.
    if (err instanceof BookingError && err.code === "slot_taken") {
      err.slots = await refreshOffer(input.organizationId, input.conversationId, {
        now: input.now,
        barberoId: barberoId ?? target.barberoId,
      });
    }
    throw err;
  });
  await clearOffers(input.organizationId, input.conversationId).catch(() => {});
  return result;
}

/**
 * Barbería — cancela una cita por venir del cliente: el camino del agente.
 *
 * Sin `confirmada` solo dice cuál sería, para preguntarle al cliente. Con
 * ella cancela ESA cita y solo si sigue a ESA hora: si el equipo la movió
 * mientras el cliente contestaba, no se cancela nada. Repetirla no falla.
 */
export async function cancelForConversation(input: {
  organizationId: string;
  conversationId: string;
  /** Para quién es la que se cancela, si hay varias. */
  paraQuien?: string | null;
  /** La que se le nombró al cliente y aceptó cancelar. */
  confirmada?: { bookingId: string; startUtc: string } | null;
  now?: Date;
}): Promise<{ cancelled: boolean; booking: CitaPorVenir & { id: string } }> {
  const { organizationId, conversationId, confirmada } = input;
  const now = input.now ?? new Date();
  const conv = await conversacionDe(organizationId, conversationId);
  const porVenir = () =>
    citasPorVenir({
      organizationId,
      conversationId,
      contactId: conv.contactId,
      isTest: conv.isTest,
      now,
    });
  const responde = async (cita: BookingRow, cancelled: boolean) => {
    const settings = await getSettings(organizationId);
    const [dicha] = await describeCitas(organizationId, [cita], settings, now);
    return { cancelled, booking: { id: cita.id, ...dicha! } };
  };

  if (!confirmada) {
    const cita = await elegirCita(await porVenir(), {
      organizationId,
      paraQuien: input.paraQuien,
      contactId: conv.contactId,
      now,
    });
    return responde(cita, false);
  }

  const cita = await getOwnBooking(organizationId, confirmada.bookingId);
  // La de otro cliente, o la de otra prueba, no existe para esta conversación.
  if (
    cita.kind !== "session" ||
    cita.contactId !== conv.contactId ||
    cita.isTest !== conv.isTest ||
    (conv.isTest && cita.conversationId !== conversationId)
  ) {
    throw new BookingError("not_found", "Cita no encontrada");
  }
  const acordada = new Date(confirmada.startUtc);
  if (cita.status === "cancelada" && cita.scheduledAt.getTime() === acordada.getTime()) {
    return responde(cita, true);
  }

  // Todo en el UPDATE: lo que el equipo haya cambiado desde la lectura cuenta.
  const [cancelada] = await getDb()
    .update(schema.booking)
    .set({
      status: "cancelada",
      notes: notasDeCancelada(cita.notes),
      updatedAt: new Date(),
    })
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.id, cita.id),
          eq(schema.booking.status, "agendada"),
          eq(schema.booking.scheduledAt, acordada),
          gte(schema.booking.scheduledAt, now)
        )
      )
    )
    .returning();
  if (!cancelada) {
    throw new BookingError(
      "booking_changed",
      "La cita cambió o ya empezó; no se canceló",
      [],
      await describeCitas(
        organizationId,
        await porVenir(),
        await getSettings(organizationId),
        now
      )
    );
  }

  // Un «sí» de más no debe apartar un horario que se ofreció antes.
  await clearOffers(organizationId, conversationId).catch(() => {});
  await despuesDeCancelar(cancelada);
  return responde(cancelada, true);
}

async function conversacionDe(
  organizationId: string,
  conversationId: string
): Promise<{ contactId: string; isTest: boolean }> {
  const [conv] = await getDb()
    .select({
      contactId: schema.conversation.contactId,
      isTest: schema.conversation.isTest,
    })
    .from(schema.conversation)
    .where(
      scoped(
        schema.conversation.organizationId,
        organizationId,
        eq(schema.conversation.id, conversationId)
      )
    )
    .limit(1);
  if (!conv) throw new BookingError("not_found", "Conversación no encontrada");
  return conv;
}

/** La cita de la que se habla. Si no queda claro cuál es, no se adivina. */
async function elegirCita(
  suyas: BookingRow[],
  input: {
    organizationId: string;
    contactId: string;
    paraQuien?: string | null;
    now: Date;
  }
): Promise<BookingRow> {
  if (suyas.length === 0) {
    throw new BookingError("not_found", "No hay una cita por venir");
  }
  let candidatas = suyas;
  if (input.paraQuien) {
    const nombre = await getContactName(input.organizationId, input.contactId);
    const persona = clavePersona(input.paraQuien, nombre);
    candidatas = suyas.filter((c) => personaDe(c, nombre) === persona);
  }
  const elegida = candidatas.length === 1 ? candidatas[0] : undefined;
  if (elegida) return elegida;
  throw new BookingError(
    "which_booking",
    "No queda claro cuál cita; no se cambió ninguna",
    [],
    await describeCitas(
      input.organizationId,
      suyas,
      await getSettings(input.organizationId),
      input.now
    )
  );
}

/** Más que suficientes para una familia; solo acota la lectura. */
const MAX_POR_VENIR = 20;

/** Las citas agendadas del contacto que aún no empiezan, de la más próxima a la última. */
async function citasPorVenir(input: {
  organizationId: string;
  conversationId: string;
  contactId: string;
  isTest: boolean;
  now: Date;
}): Promise<BookingRow[]> {
  return getDb()
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        input.organizationId,
        and(
          eq(schema.booking.contactId, input.contactId),
          eq(schema.booking.kind, "session"),
          eq(schema.booking.status, "agendada"),
          // Igual que en el contexto: lo real y lo de prueba no se mezclan, y
          // una prueba no toca la cita que dejó otra corrida.
          eq(schema.booking.isTest, input.isTest),
          input.isTest
            ? eq(schema.booking.conversationId, input.conversationId)
            : undefined,
          gte(schema.booking.scheduledAt, input.now)
        )
      )
    )
    .orderBy(asc(schema.booking.scheduledAt))
    .limit(MAX_POR_VENIR);
}

function personaDe(cita: BookingRow, nombreDelCliente: string): string {
  return clavePersona(personaDeNotas(cita.notes), nombreDelCliente);
}

async function describeCitas(
  organizationId: string,
  citas: BookingRow[],
  settings: CalendarSettings,
  now = new Date()
): Promise<CitaPorVenir[]> {
  const nombres = new Map((await listBarberos(organizationId)).map((b) => [b.id, b.name]));
  return citas.map((c) => ({
    startUtc: c.scheduledAt.toISOString(),
    label: etiquetaDeCita(
      { scheduledAt: c.scheduledAt, barberoName: c.barberoId ? nombres.get(c.barberoId) : null },
      settings.timezone,
      now
    ),
    paraQuien: personaDeNotas(c.notes),
  }));
}

/**
 * Cancela una cita (o quita un bloqueo) que siga agendada. Idempotente: si ya
 * estaba cancelada no cambia nada y devuelve null.
 *
 * Barbería — una cita cerrada (realizada o no asistió) no se cancela. Con
 * `siSigueA` (el botón de un recordatorio) tampoco si la movieron o ya empezó.
 * Todo se comprueba en el UPDATE.
 */
export async function cancelBooking(input: {
  organizationId: string;
  bookingId: string;
  siSigueA?: Date;
  now?: Date;
}): Promise<BookingRow | null> {
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.status === "cancelada") return null;

  const [cancelada] = await getDb()
    .update(schema.booking)
    .set({ status: "cancelada", updatedAt: new Date() })
    .where(
      scoped(
        schema.booking.organizationId,
        input.organizationId,
        and(
          eq(schema.booking.id, booking.id),
          eq(schema.booking.status, "agendada"),
          input.siSigueA ? eq(schema.booking.scheduledAt, input.siSigueA) : undefined,
          input.siSigueA
            ? gte(schema.booking.scheduledAt, input.now ?? new Date())
            : undefined
        )
      )
    )
    .returning();
  if (!cancelada) {
    if (booking.status !== "agendada") {
      throw new BookingError("invalid", "Esta cita ya se cerró. Deshazlo primero para cancelarla.");
    }
    throw new BookingError("booking_changed", CAMBIO);
  }
  await despuesDeCancelar(cancelada);
  return cancelada;
}

async function despuesDeCancelar(booking: BookingRow): Promise<void> {
  const settings = await getSettings(booking.organizationId);
  await withConnector(booking, settings, async (conn, externalRef) => {
    await conn.deleteMeeting(externalRef);
  });

  publish(booking.organizationId, {
    type: "booking.updated",
    data: { bookingId: booking.id },
  });
}

/** Cierra una cita: vino o no vino. Solo desde su hora y si sigue agendada. */
export async function markBookingStatus(input: {
  organizationId: string;
  bookingId: string;
  status: "realizada" | "no_show";
  now?: Date;
}): Promise<void> {
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (booking.kind !== "session") {
    throw new BookingError("invalid", "Un bloqueo no se marca: se mueve o se quita");
  }
  if (booking.status === input.status) return;
  if (booking.status !== "agendada") {
    throw new BookingError("invalid", "Esta cita ya se cerró. Deshazlo primero para cambiarla.");
  }
  const now = input.now ?? new Date();
  if (booking.scheduledAt.getTime() > now.getTime()) {
    throw new BookingError("invalid", "Todavía no es la hora de esta cita");
  }

  const [cerrada] = await getDb()
    .update(schema.booking)
    .set({ status: input.status, updatedAt: new Date() })
    .where(
      scoped(
        schema.booking.organizationId,
        input.organizationId,
        and(
          eq(schema.booking.id, booking.id),
          eq(schema.booking.status, "agendada"),
          eq(schema.booking.scheduledAt, booking.scheduledAt)
        )
      )
    )
    .returning();
  if (!cerrada) throw new BookingError("booking_changed", CAMBIO);
  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: booking.id },
  });
}

/**
 * Barbería — «Deshacer»: una cita realizada, marcada como que no asistió o
 * cancelada vuelve a quedar agendada, a la misma hora y con el mismo barbero.
 * Solo si ese horario sigue libre: cancelar y «no asistió» lo habían soltado.
 */
export async function reopenBooking(input: {
  organizationId: string;
  bookingId: string;
  now?: Date;
}): Promise<void> {
  const { organizationId } = input;
  const booking = await getOwnBooking(organizationId, input.bookingId);
  if (booking.kind !== "session") {
    throw new BookingError("invalid", "Ese bloqueo ya se quitó: crea otro");
  }
  if (booking.status === "agendada") return;

  const porVenir = booking.scheduledAt.getTime() > (input.now ?? new Date()).getTime();
  // Las de prueba no ocupan la agenda real.
  if (!booking.isTest) {
    if (porVenir && booking.barberoId) {
      const suyo = (await listBarberos(organizationId)).find((b) => b.id === booking.barberoId);
      if (!suyo?.active) {
        throw new BookingError("invalid", "Ese barbero ya no está activo. Crea una cita nueva con otro.");
      }
    }
    const ocupado = await enElMismoTramo(organizationId, {
      inicio: booking.scheduledAt,
      minutos: booking.durationMinutes,
      barberoId: booking.barberoId,
      exceptoId: booking.id,
    });
    if (ocupado.length > 0) throw new BookingError("slot_taken", "Ese horario ya se ocupó");
  }

  // Al cancelar se borró la reunión del proveedor: su enlace ya no sirve.
  const sinReunion = booking.status === "cancelada";
  let reabierta: BookingRow | undefined;
  try {
    [reabierta] = await getDb()
      .update(schema.booking)
      .set({
        status: "agendada",
        notes: notasDeReabierta(booking.notes),
        ...(sinReunion ? { externalRef: null, meetingLink: null, linkPending: false } : {}),
        updatedAt: new Date(),
      })
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          and(eq(schema.booking.id, booking.id), eq(schema.booking.status, booking.status))
        )
      )
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) throw new BookingError("slot_taken", "Ese horario ya se ocupó");
    throw err;
  }
  if (!reabierta) throw new BookingError("booking_changed", CAMBIO);

  if (sinReunion && porVenir) {
    const nombre = booking.contactId ? await getContactName(organizationId, booking.contactId) : "";
    await deliverMeeting(reabierta, await getSettings(organizationId), nombre);
  }
  publish(organizationId, { type: "booking.updated", data: { bookingId: booking.id } });
}

/**
 * Reintenta la entrega de una cita que quedó sin enlace porque el proveedor
 * falló. Habla con el conector con el que NACIÓ la cita, no con el activo.
 *
 * Sin esto, un hipo del proveedor sería una pérdida silenciosa que nadie
 * repara — que es exactamente lo que pasa hoy en el fork.
 */
export async function retryMeetingLink(input: {
  organizationId: string;
  bookingId: string;
}): Promise<BookingResult> {
  const booking = await getOwnBooking(input.organizationId, input.bookingId);
  if (!booking.linkPending) {
    throw new BookingError("invalid", "Esta cita no tiene un enlace pendiente");
  }
  const settings = await getSettings(input.organizationId);
  const contactName = booking.contactId
    ? await getContactName(input.organizationId, booking.contactId)
    : "";
  const delivered = await deliverMeeting(booking, settings, contactName);

  publish(input.organizationId, {
    type: "booking.updated",
    data: { bookingId: delivered.id },
  });
  return {
    booking: delivered,
    meetingLink: delivered.meetingLink,
    linkPending: delivered.linkPending,
    label: labelInTz(delivered.scheduledAt.toISOString(), settings.timezone),
  };
}

/**
 * Crea la reunión en el proveedor y la guarda en la cita.
 *
 * SANDBOX: una cita del Laboratorio jamás llega a un conector. La aserción va
 * aquí, ANTES de resolver cuál es, para que valga igual para todos — hoy y
 * para el que agregue un fork mañana.
 */
async function deliverMeeting(
  booking: BookingRow,
  settings: CalendarSettings,
  contactName: string
): Promise<BookingRow> {
  if (booking.isTest) return booking;
  const connectorId = (booking.connector ?? settings.connector) as ConnectorId;

  try {
    const conn = await bindConnector(
      booking.organizationId,
      connectorId,
      settings
    );

    // Si la cita YA tiene reunión, esto es un reintento: se vuelve a leer, no
    // se crea otra. Sin esta rama, reintentar el enlace de un evento de Google
    // dejaría al dueño con dos citas en su calendario.
    const meeting =
      booking.externalRef && conn.refreshMeeting
        ? await conn.refreshMeeting(booking.externalRef)
        : await conn.createMeeting({
            topic: contactName ? `Cita — ${contactName}` : "Cita",
            startUtc: booking.scheduledAt.toISOString(),
            durationMinutes: booking.durationMinutes,
            timezone: settings.timezone,
            notes: booking.notes ?? undefined,
          });

    return await persistDelivery(booking.id, {
      externalRef: meeting.externalId ?? booking.externalRef,
      meetingLink: meeting.joinUrl,
      // Un conector que promete enlace por cita y no lo trajo todavía deja la
      // cita "sin enlace" — reintentable. `enlace-fijo` sin sala configurada,
      // en cambio, no tiene nada pendiente: simplemente no hay enlace.
      linkPending: CONNECTOR_META[connectorId].perBookingLink && !meeting.joinUrl,
    });
  } catch (err) {
    console.warn(
      `[agenda] el conector ${connectorId} no pudo entregar la reunión: ${err}`
    );
    if (err instanceof ConnectorError && err.isAuthError) {
      await markConnectorAuthError(booking.organizationId, connectorId).catch(
        () => {}
      );
    }
    // La cita ya existe y se queda: el enlace es lo único que falta. Se
    // conserva la referencia externa si ya la había, para que el reintento
    // sepa que no debe crear otra reunión.
    return await persistDelivery(booking.id, {
      externalRef: booking.externalRef,
      meetingLink: null,
      linkPending: true,
    });
  }
}

async function persistDelivery(
  bookingId: string,
  values: {
    externalRef: string | null;
    meetingLink: string | null;
    linkPending: boolean;
  }
): Promise<BookingRow> {
  const db = getDb();
  const rows = await db
    .update(schema.booking)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(schema.booking.id, bookingId))
    .returning();
  return rows[0]!;
}

/**
 * Corre un efecto sobre el proveedor de una cita ya creada (mover, borrar).
 * Best-effort y con el mismo guardarraíl de sandbox. Sin `external_ref` no hay
 * nada que mover: el conector no generó reunión (p. ej. el enlace fijo).
 */
async function withConnector(
  booking: BookingRow,
  settings: CalendarSettings,
  run: (
    conn: Awaited<ReturnType<typeof bindConnector>>,
    externalRef: string
  ) => Promise<void>
): Promise<void> {
  if (booking.isTest || !booking.externalRef) return;
  const connectorId = (booking.connector ?? settings.connector) as ConnectorId;
  try {
    const conn = await bindConnector(
      booking.organizationId,
      connectorId,
      settings
    );
    await run(conn, booking.externalRef);
  } catch (err) {
    console.warn(`[agenda] efecto en ${connectorId} falló: ${err}`);
    if (err instanceof ConnectorError && err.isAuthError) {
      await markConnectorAuthError(booking.organizationId, connectorId).catch(
        () => {}
      );
    }
  }
}

/**
 * Alternativas frescas para re-ofrecer. Si hay conversación, quedan
 * REGISTRADAS como su nueva oferta: el cliente puede aceptar una de inmediato
 * y la validación seguirá siendo válida.
 */
async function refreshOffer(
  organizationId: string,
  conversationId: string | null | undefined,
  opts: { now?: Date; barberoId?: string | null }
): Promise<OfferedSlot[]> {
  let fresh: AvailableSlot[] = [];
  try {
    // Barbería: las alternativas son del mismo barbero que se pidió.
    fresh = (
      await computeAvailability(organizationId, {
        now: opts.now,
        barberoId: opts.barberoId,
      })
    ).slice(0, FRESH_ALTERNATIVES);
  } catch (err) {
    console.warn(`[agenda] no pude calcular alternativas: ${err}`);
    return [];
  }
  const offers: OfferedSlot[] = fresh.map((s) => ({
    startUtc: s.startUtc,
    label: s.label,
    barberoId: s.agenda?.id ?? null,
  }));
  if (conversationId && offers.length > 0) {
    await replaceOffers(organizationId, conversationId, offers).catch((err) => {
      console.warn(`[agenda] no pude registrar la nueva oferta: ${err}`);
    });
  }
  return offers;
}

async function getOwnBooking(
  organizationId: string,
  bookingId: string
): Promise<BookingRow> {
  const db = getDb();
  const rows = await db
    .select()
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        eq(schema.booking.id, bookingId)
      )
    )
    .limit(1);
  if (!rows[0]) throw new BookingError("not_found", "Cita no encontrada");
  return rows[0];
}

async function getContactName(
  organizationId: string,
  contactId: string
): Promise<string> {
  const db = getDb();
  const rows = await db
    .select({ name: schema.contact.name })
    .from(schema.contact)
    .where(
      scoped(
        schema.contact.organizationId,
        organizationId,
        eq(schema.contact.id, contactId)
      )
    )
    .limit(1);
  return rows[0]?.name ?? "";
}

/**
 * El lead avanza a la siguiente etapa abierta al agendar — solo hacia adelante,
 * nunca retrocede.
 *
 * Pasa por `moveLeadToStage`, la única puerta que puede escribir `stage_id`:
 * mover el lead y registrar el movimiento en la bitácora son la misma
 * operación. Escribir el UPDATE aquí no truena, solo hace que las gráficas
 * mientan meses después — y hay un test de vigilancia que lo impide.
 */
async function advanceLeadStage(
  organizationId: string,
  contactId: string,
  source: "bot" | "dueno"
): Promise<void> {
  const db = getDb();
  const leads = await db
    .select({ id: schema.lead.id, stageId: schema.lead.stageId })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        eq(schema.lead.contactId, contactId)
      )
    )
    .limit(1);
  const lead = leads[0];
  if (!lead) return;

  const stages = await db
    .select({
      id: schema.pipelineStage.id,
      position: schema.pipelineStage.position,
      kind: schema.pipelineStage.kind,
    })
    .from(schema.pipelineStage)
    .where(scoped(schema.pipelineStage.organizationId, organizationId))
    .orderBy(asc(schema.pipelineStage.position));

  const currentIdx = stages.findIndex((s) => s.id === lead.stageId);
  if (currentIdx < 0) return;
  const nextOpen = stages.find((s, i) => i > currentIdx && s.kind === "open");
  if (!nextOpen) return; // ya está en la última etapa abierta (o en un ancla)

  await moveLeadToStage({
    organizationId,
    leadId: lead.id,
    toStageId: nextOpen.id,
    source,
    extra: { lastActivityAt: new Date() },
  });
}

/** Citas que ocupan agenda de verdad. */
export const ACTIVE_STATUSES = ["agendada", "realizada"] as const;

/** ¿Hay alguna cita activa para este contacto? Lo usa el agente. */
export async function hasActiveBooking(
  organizationId: string,
  contactId: string,
  now = new Date()
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select({ id: schema.booking.id })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          eq(schema.booking.contactId, contactId),
          eq(schema.booking.kind, "session"),
          inArray(schema.booking.status, [...ACTIVE_STATUSES]),
          gte(schema.booking.scheduledAt, now)
        )
      )
    )
    .limit(1);
  return rows.length > 0;
}

/** 23505 = unique_violation de Postgres. */
function isUniqueViolation(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const code = (err as { code?: unknown }).code;
  if (code === "23505") return true;
  // Drizzle envuelve el error del driver: el código real viaja en `cause`.
  const cause = (err as { cause?: unknown }).cause;
  return (
    typeof cause === "object" &&
    cause !== null &&
    (cause as { code?: unknown }).code === "23505"
  );
}
