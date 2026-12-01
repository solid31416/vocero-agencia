import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  addDaysISO,
  eachDateInRange,
  expandWorkingDayToUtc,
  labelInTz,
  overlaps,
  todayInTz,
  weekdayKeyOf,
  zonedWallClockToUtc,
  type SlotUtc,
} from "@/lib/time/slots";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";
import { listBarberos, type Barbero } from "@/server/agenda/barberos";
import { labelConBarbero, type AgendaRef } from "@/server/agenda/etiqueta";

export type { AgendaRef };

/**
 * 015 — Motor de disponibilidad:
 *   horario semanal del negocio − citas activas − bloqueos manuales.
 *
 * Barbería — con barberos activos, lo mismo POR BARBERO: su horario (o el del
 * negocio) − sus citas − los bloqueos generales. Sin barbero pedido salen los
 * de todos, cada instante una vez, a nombre del barbero con menos citas en el
 * rango (empate: el primero de la lista). Es la forma que Nea espera de
 * `booking.agendas` (vocero-cloud 233).
 *
 * Limitación v1 documentada (Constitución VII): NO lee calendarios externos.
 * Es una decisión, no un olvido: meter al proveedor en este camino acoplaría su
 * latencia y sus caídas a la pantalla que más se usa. Los compromisos de fuera
 * se reflejan con bloqueos manuales.
 */

export type AvailableSlot = SlotUtc & {
  label: string;
  /** Barbería — de quién es el horario; ausente sin barberos. */
  agenda?: AgendaRef;
  /** Barbería — quién MÁS está libre a esa hora; ausente si nadie más. */
  otrasAgendas?: AgendaRef[];
};

/**
 * PURA: desde cuándo se puede apartar. La anticipación mínima es para el
 * cliente que escribe. El equipo agenda a quien llega al local: sin
 * anticipación, y también el turno que ya empezó y todavía no termina.
 */
export function desdeCuando(
  settings: Pick<CalendarSettings, "minNoticeHours" | "slotMinutes">,
  now: Date,
  delPersonal: boolean
): { now: Date; minNoticeHours: number } {
  return delPersonal
    ? { now: new Date(now.getTime() - settings.slotMinutes * 60_000 + 1), minNoticeHours: 0 }
    : { now, minNoticeHours: settings.minNoticeHours };
}

/** Algo que ocupa agenda; `barberoId` null ⇒ ocupa a TODOS (bloqueo general). */
export type BusyInterval = SlotUtc & { barberoId: string | null };

/** El horario de un barbero: el suyo, o el del negocio si no tiene propio. */
export function settingsDeBarbero(
  settings: CalendarSettings,
  barbero: Pick<Barbero, "weeklyHours">
): CalendarSettings {
  return barbero.weeklyHours
    ? { ...settings, weeklyHours: barbero.weeklyHours }
    : settings;
}

/**
 * PURA: los huecos libres de varios barberos, cada instante una vez, con los
 * demás que también están libres a esa hora en `otrasAgendas`.
 * Sin BD ni reloj: tests/unit/barberia-disponibilidad.test.ts.
 */
export function libresPorBarbero(
  settings: CalendarSettings,
  barberos: Pick<Barbero, "id" | "name" | "weeklyHours">[],
  busy: BusyInterval[],
  opts: { fromISO: string; toISO: string; now: Date }
): AvailableSlot[] {
  const elegido = new Map<number, { slot: AvailableSlot; carga: number; orden: number }>();
  const libresEn = new Map<number, AgendaRef[]>();
  barberos.forEach((b, orden) => {
    const suyos = busy.filter((x) => x.barberoId === null || x.barberoId === b.id);
    const carga = busy.filter((x) => x.barberoId === b.id).length;
    const agenda = { id: b.id, name: b.name };
    const libres = filterFreeSlots(
      buildCandidateSlots(settingsDeBarbero(settings, b), opts.fromISO, opts.toISO),
      suyos,
      { now: opts.now, minNoticeHours: settings.minNoticeHours, timezone: settings.timezone }
    );
    for (const s of libres) {
      const t = Date.parse(s.startUtc);
      libresEn.set(t, [...(libresEn.get(t) ?? []), agenda]);
      const previo = elegido.get(t);
      if (
        !previo ||
        carga < previo.carga ||
        (carga === previo.carga && orden < previo.orden)
      ) {
        elegido.set(t, {
          slot: { ...s, label: labelConBarbero(s.label, agenda), agenda },
          carga,
          orden,
        });
      }
    }
  });
  return [...elegido]
    .map(([t, { slot }]) => {
      const otrasAgendas = (libresEn.get(t) ?? []).filter((a) => a.id !== slot.agenda?.id);
      return otrasAgendas.length > 0 ? { ...slot, otrasAgendas } : slot;
    })
    .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
}

/**
 * PURA: expande el horario semanal a slots candidatos en UTC. Sin BD, sin
 * reloj — se testea sola (tests/unit/availability.test.ts).
 */
export function buildCandidateSlots(
  settings: CalendarSettings,
  fromISO: string,
  toISO: string
): SlotUtc[] {
  const tz = settings.timezone;
  const candidates: SlotUtc[] = [];
  for (const date of eachDateInRange(fromISO, toISO)) {
    const weekday = weekdayKeyOf(date, tz);
    if (!weekday) continue;
    const intervals = settings.weeklyHours[weekday] ?? [];
    if (intervals.length === 0) continue; // día cerrado
    candidates.push(
      ...expandWorkingDayToUtc(
        date,
        intervals,
        tz,
        settings.slotMinutes,
        settings.bufferMinutes
      )
    );
  }
  return candidates;
}

/**
 * PURA: descarta lo que ya pasó (con aviso mínimo) y lo que se solapa con algo
 * ocupado, ordena y etiqueta.
 */
export function filterFreeSlots(
  candidates: SlotUtc[],
  busy: SlotUtc[],
  opts: { now: Date; minNoticeHours: number; timezone: string }
): AvailableSlot[] {
  const minStartMs = opts.now.getTime() + opts.minNoticeHours * 3_600_000;
  return candidates
    .filter((c) => Date.parse(c.startUtc) >= minStartMs)
    .filter(
      (c) =>
        !busy.some((b) => overlaps(c.startUtc, c.endUtc, b.startUtc, b.endUtc))
    )
    .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc))
    .map((c) => ({ ...c, label: labelInTz(c.startUtc, opts.timezone) }));
}

export async function computeAvailability(
  organizationId: string,
  opts?: {
    fromISO?: string;
    toISO?: string;
    excludeBookingId?: string;
    now?: Date;
    settings?: CalendarSettings;
    /**
     * Barbería — solo los de este barbero. Ausente o null ⇒ los de todos.
     * Un id que no es de un barbero activo no tiene horarios.
     */
    barberoId?: string | null;
    barberos?: Barbero[];
    /** Barbería — lo pide el equipo desde la pantalla (ver `desdeCuando`). */
    delPersonal?: boolean;
  }
): Promise<AvailableSlot[]> {
  const settings = opts?.settings ?? (await getSettings(organizationId));
  const now = opts?.now ?? new Date();
  const tz = settings.timezone;
  const minimo = desdeCuando(settings, now, opts?.delPersonal ?? false);

  const from = opts?.fromISO ?? todayInTz(now, tz);
  const to = opts?.toISO ?? addDaysISO(from, settings.maxDaysAhead);

  const barberos =
    opts?.barberos ?? (await listBarberos(organizationId, { soloActivos: true }));
  const rango = {
    fromUtc: zonedWallClockToUtc(from, "00:00", tz) ?? new Date(0),
    toUtc:
      zonedWallClockToUtc(addDaysISO(to, 1), "00:00", tz) ??
      new Date(now.getTime() + 86_400_000 * 61),
    excludeBookingId: opts?.excludeBookingId,
  };

  if (barberos.length > 0) {
    const objetivo = opts?.barberoId
      ? barberos.filter((b) => b.id === opts.barberoId)
      : barberos;
    if (objetivo.length === 0) return [];
    const busy = await getBusyIntervals(organizationId, rango);
    return libresPorBarbero(
      { ...settings, minNoticeHours: minimo.minNoticeHours },
      objetivo,
      busy,
      { fromISO: from, toISO: to, now: minimo.now }
    );
  }

  const candidates = buildCandidateSlots(settings, from, to);
  if (candidates.length === 0) return [];

  const busy = await getBusyIntervals(organizationId, rango);

  return filterFreeSlots(candidates, busy, { ...minimo, timezone: tz });
}

/**
 * Cuántos turnos tiene un día en el horario (sin restar citas), para
 * distinguir «cerrado» de «lleno». Con barberos, la suma de los pedidos.
 */
export async function candidatosDelDia(
  organizationId: string,
  settings: CalendarSettings,
  date: string,
  barberoId?: string | null
): Promise<number> {
  const barberos = await listBarberos(organizationId, { soloActivos: true });
  if (barberos.length === 0) return buildCandidateSlots(settings, date, date).length;
  return barberos
    .filter((b) => !barberoId || b.id === barberoId)
    .reduce(
      (n, b) => n + buildCandidateSlots(settingsDeBarbero(settings, b), date, date).length,
      0
    );
}

/**
 * Re-valida que un instante concreto siga libre. Se llama AL CONFIRMAR, nunca
 * al ofrecer. `excludeBookingId` permite reprogramar sin que la propia cita se
 * bloquee a sí misma.
 *
 * Solo recalcula ±1 día alrededor del instante pedido.
 *
 * OJO: esto reduce la ventana de la carrera, no la cierra — entre este SELECT
 * y el INSERT cabe otra confirmación. Quien cierra de verdad es el índice
 * único parcial de `booking` (research D7); esto existe para dar una respuesta
 * útil (con alternativas) en el caso normal.
 */
export async function findSlot(
  organizationId: string,
  whenISO: string,
  opts?: {
    excludeBookingId?: string;
    now?: Date;
    settings?: CalendarSettings;
    /** Barbería — libre CON este barbero; ausente/null ⇒ con cualquiera. */
    barberoId?: string | null;
    /** Barbería — lo pide el equipo desde la pantalla (ver `desdeCuando`). */
    delPersonal?: boolean;
  }
): Promise<AvailableSlot | null> {
  const target = Date.parse(whenISO);
  if (Number.isNaN(target)) return null;

  const settings = opts?.settings ?? (await getSettings(organizationId));
  const dayInTz = todayInTz(new Date(target), settings.timezone);

  const slots = await computeAvailability(organizationId, {
    fromISO: addDaysISO(dayInTz, -1),
    toISO: addDaysISO(dayInTz, 1),
    excludeBookingId: opts?.excludeBookingId,
    now: opts?.now,
    settings,
    barberoId: opts?.barberoId,
    delPersonal: opts?.delPersonal,
  });
  return slots.find((s) => Date.parse(s.startUtc) === target) ?? null;
}

async function getBusyIntervals(
  organizationId: string,
  input: { fromUtc: Date; toUtc: Date; excludeBookingId?: string }
): Promise<BusyInterval[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.booking.id,
      scheduledAt: schema.booking.scheduledAt,
      durationMinutes: schema.booking.durationMinutes,
      barberoId: schema.booking.barberoId,
    })
    .from(schema.booking)
    .where(
      scoped(
        schema.booking.organizationId,
        organizationId,
        and(
          // Canceladas y no-show liberan el hueco.
          inArray(schema.booking.status, ["agendada", "realizada"]),
          // Sandbox: una cita de prueba no consume la agenda real.
          eq(schema.booking.isTest, false),
          gte(schema.booking.scheduledAt, input.fromUtc),
          lte(schema.booking.scheduledAt, input.toUtc)
        )
      )
    );

  return rows
    .filter((r) => r.id !== input.excludeBookingId)
    .map((r) => ({
      startUtc: r.scheduledAt.toISOString(),
      endUtc: new Date(
        r.scheduledAt.getTime() + r.durationMinutes * 60_000
      ).toISOString(),
      barberoId: r.barberoId,
    }));
}
