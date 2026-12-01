"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, MessageSquareText, Sparkles, Undo2, Video, X } from "lucide-react";
import type { AvisoDto } from "@/lib/aviso-cita";
import { addDaysISO } from "@/lib/time/slots";
import {
  bookingSegments,
  dayHeading,
  groupSlotsByDay,
  hhmm,
  longDayLabel,
  type DaySlot,
} from "@/lib/time/calendar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  bookingTitle,
  bookingTone,
  canRetrySync,
  estiloBarbero,
  statusLabel,
  type Booking,
  type ColoresBarbero,
} from "./booking-look";
import type { CitaAfectada } from "./citas-afectadas";
import { AvisarCliente, MoverBloqueo, MoverCita } from "./mover";

/**
 * 215 — La cita, abierta, sin salir del calendario. Tiene TODO lo que tenía la
 * tarjeta de la lista de antes (acciones, enlace, notas y el reintento del
 * enlace): el calendario cambia cómo se ve la agenda, no lo que se puede hacer
 * con ella.
 */

export type ActResult =
  /** `aviso`: cómo le fue al mensaje para el cliente; null si no se pidió. */
  | { ok: true; aviso: AvisoDto | null }
  /** `citas`: las que caen en un bloqueo; hay que confirmarlo. */
  | { ok: false; message: string; citas: CitaAfectada[] | null };

/** Barbería — lo que se pregunta antes de hacerlo. */
type Accion = "realizada" | "no_show" | "cancel" | "reopen";

function pregunta(accion: Accion, isSession: boolean): { texto: string; si: string } {
  switch (accion) {
    case "realizada":
      return { texto: "¿La cita se hizo? Contará como una visita del cliente.", si: "Sí, realizada" };
    case "no_show":
      return { texto: "¿El cliente no llegó? Su horario quedará libre.", si: "Sí, no asistió" };
    case "reopen":
      return {
        texto:
          "¿Dejarla agendada otra vez? Solo se puede si su horario sigue libre. No se le avisa al cliente.",
        si: "Sí, dejarla agendada",
      };
    case "cancel":
      return isSession
        ? { texto: "¿Cancelar esta cita? Su horario quedará libre.", si: "Sí, cancelar cita" }
        : { texto: "¿Quitar este bloqueo? Ese tiempo se volverá a ofrecer.", si: "Sí, quitar bloqueo" };
  }
}

export function BookingDrawer({
  booking: b,
  colores,
  barberos,
  timezone,
  today,
  nowMs,
  onClose,
  onAct,
  onRescheduled,
}: {
  booking: Booking;
  colores: ColoresBarbero;
  /** Barbería — a quién se le puede pasar la cita. */
  barberos: { id: string; name: string; active: boolean }[];
  timezone: string;
  today: string;
  nowMs: number;
  onClose: () => void;
  /** PATCH a la cita; devuelve el error del servidor si lo hay. */
  onAct: (body: Record<string, unknown>) => Promise<ActResult>;
  /** La cita se movió: el calendario salta a su día nuevo. */
  onRescheduled: (startUtc: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const [confirmando, setConfirmando] = useState<Accion | null>(null);
  const [avisar, setAvisar] = useState<boolean | null>(null);
  const [aviso, setAviso] = useState<AvisoDto | null>(null);

  // Otra cita, otro panel: ni el error ni el selector de horarios se heredan.
  useEffect(() => {
    setError(null);
    setRescheduling(false);
    setAviso(null);
  }, [b.id]);

  // Si la cita cambió, lo que se estaba preguntando ya no aplica.
  useEffect(() => setConfirmando(null), [b.id, b.status, b.scheduledAtUtc]);

  // Escape cierra: el mismo gesto que el cajón del Pipeline.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function run(body: Record<string, unknown>): Promise<ActResult> {
    setBusy(true);
    setError(null);
    setAviso(null);
    const result = await onAct(body);
    setBusy(false);
    if (result.ok) setAviso(result.aviso);
    // Las citas de un bloqueo se enseñan en su formulario, no como error.
    else if (!result.citas) setError(result.message);
    return result;
  }

  function preguntar(accion: Accion) {
    setError(null);
    setAviso(null);
    setRescheduling(false);
    setAvisar(null);
    setConfirmando(accion);
  }

  async function confirmar(accion: Accion) {
    await run(
      accion === "cancel"
        ? { action: "cancel", avisar: avisable && avisar === true }
        : accion === "reopen"
          ? { action: "reopen" }
          : { action: "status", status: accion }
    );
    setConfirmando(null);
  }

  const segments = bookingSegments(b.scheduledAtUtc, b.durationMinutes, timezone);
  const first = segments[0];
  const last = segments[segments.length - 1];
  const isSession = b.kind === "session";
  const active = b.status === "agendada";
  const yaEmpezo = Date.parse(b.scheduledAtUtc) <= nowMs;
  // Cancelar una cita que ya pasó no se le avisa a nadie.
  const avisable = isSession && !b.isTest && b.contact !== null && !yaEmpezo;
  const endMs = Date.parse(b.scheduledAtUtc) + b.durationMinutes * 60_000;
  const tone = bookingTone(b);

  return (
    <>
      {/* Velo solo en el celular, donde el panel tapa todo. En escritorio el
          panel es lateral y NO modal, como el detalle de Google: tocar otra
          cita del calendario cambia el panel sin cerrarlo primero. */}
      <button
        aria-label="Cerrar la cita"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 z-40 bg-overlay md:hidden"
      />

      <aside
        role="dialog"
        aria-label={`${isSession ? "Cita" : "Bloqueo"}: ${bookingTitle(b)}`}
        className="fixed inset-y-0 right-0 z-50 flex w-[min(400px,94vw)] flex-col border-l bg-popover shadow-pop lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none"
      >
        <header className="flex items-center justify-between border-b px-4 py-3">
          <h3 className="kicker text-text-2">{isSession ? "Cita" : "Bloqueo de horario"}</h3>
          <button
            autoFocus
            onClick={onClose}
            aria-label="Cerrar el panel de la cita"
            className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          {/* Qué y cuándo */}
          <section className="space-y-3 border-b p-4">
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className={cn("mt-1.5 h-3 w-3 shrink-0 rounded-full", tone.dot)}
                style={estiloBarbero(b, colores).dot}
              />
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-[17px] font-bold leading-snug",
                    b.status === "cancelada" && "text-text-3 line-through"
                  )}
                >
                  {bookingTitle(b)}
                </p>
                {first && last && (
                  <p className="mt-0.5 text-sm text-text-2 first-letter:uppercase">
                    {longDayLabel(first.day)} · {hhmm(first.startMin)} – {hhmm(last.endMin)}
                    {last.day !== first.day && " del día siguiente"}
                  </p>
                )}
                <p className="text-xs text-text-3">
                  {b.durationMinutes} min · {timezone}
                </p>
                {(b.barbero || b.servicio) && (
                  <p className="mt-1 text-sm text-text-2">
                    {b.barbero && <>Con <strong className="font-semibold">{b.barbero.name}</strong></>}
                    {b.barbero && b.servicio && " · "}
                    {b.servicio && b.servicio.name}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Badge
                variant={
                  b.status === "realizada"
                    ? "success"
                    : b.status === "no_show"
                      ? "warning"
                      : b.status === "cancelada"
                        ? "secondary"
                        : "default"
                }
              >
                {statusLabel(b)}
              </Badge>
              {isSession && (
                <Badge variant="secondary" className="gap-1">
                  {b.source === "ai" && <Sparkles className="h-3 w-3" />}
                  {b.source === "ai" ? "Agendó la IA" : "Manual"}
                </Badge>
              )}
              {b.isTest && <Badge variant="secondary">Prueba del Laboratorio</Badge>}
              {canRetrySync(b) && <Badge variant="warning">Sin enlace</Badge>}
            </div>

            {active && endMs < nowMs && isSession && (
              <p className="rounded-sm bg-warning-tint px-3 py-2 text-xs text-warning-text">
                La hora ya pasó: márcala como realizada o como que no asistió.
              </p>
            )}
          </section>

          {/* Con quién y dónde (la nota de un bloqueo ya es su título) */}
          {((b.contact && b.conversationId) || b.meetingLink || (b.notes && isSession)) && (
            <section className="space-y-2 border-b p-4">
              {b.contact && b.conversationId && (
                <Link
                  href={`/inbox?contact=${b.contact.id}`}
                  className="flex w-full items-center justify-center gap-2 rounded-md border bg-secondary px-3 py-2 text-sm font-medium hover:bg-accent"
                >
                  <MessageSquareText className="h-4 w-4" /> Abrir conversación
                </Link>
              )}
              {b.meetingLink && (
                <a
                  href={b.meetingLink}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="flex items-center gap-2 break-all text-sm text-brand-text hover:underline"
                >
                  <Video className="h-4 w-4 shrink-0" /> Enlace de la reunión
                </a>
              )}
              {b.connector === "google" && (
                <p className="text-xs text-text-3">
                  Mueve y cancela desde el CRM: los cambios hechos en Google Calendar no se importan.
                </p>
              )}
              {b.notes && isSession && (
                <div>
                  <p className="kicker mb-1">Notas</p>
                  <p className="whitespace-pre-wrap text-sm text-text-2">{b.notes}</p>
                </div>
              )}
            </section>
          )}

          {/* El proveedor falló al crear la reunión. La cita existe; lo único
              que falta es el enlace, y se reintenta desde aquí — sin esto, un
              hipo del proveedor sería una pérdida silenciosa. */}
          {canRetrySync(b) && (
            <section className="border-b p-4">
              <div className="space-y-2 rounded-sm bg-subtle p-3">
                <p className="text-sm text-text-2">
                  Esta cita quedó sin enlace: el proveedor no respondió.
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run({ action: "retry_link" })}
                >
                  Reintentar enlace
                </Button>
              </div>
            </section>
          )}

          {rescheduling && active && isSession && (
            <MoverCita
              key={b.id}
              booking={b}
              barberos={barberos}
              today={today}
              busy={busy}
              onCancel={() => setRescheduling(false)}
              onMover={async (startUtc, barberoId, conAviso) => {
                const r = await run({
                  action: "reschedule",
                  startUtc,
                  ...(barberoId ? { barberoId } : {}),
                  avisar: conAviso,
                });
                if (r.ok) {
                  setRescheduling(false);
                  onRescheduled(startUtc);
                }
                return r;
              }}
            />
          )}

          {rescheduling && active && !isSession && (
            <MoverBloqueo
              key={b.id}
              booking={b}
              timezone={timezone}
              busy={busy}
              onCancel={() => setRescheduling(false)}
              onMover={async (startUtc, aunqueHayaCitas) => {
                const r = await run({ action: "reschedule", startUtc, aunqueHayaCitas });
                if (r.ok) {
                  setRescheduling(false);
                  onRescheduled(startUtc);
                }
                return r;
              }}
            />
          )}

          {aviso && (
            <p
              role="status"
              className={cn(
                "mx-4 mt-4 rounded-sm px-3 py-2 text-sm",
                aviso.enviado ? "bg-success-tint text-success-text" : "bg-warning-tint text-warning-text"
              )}
            >
              {aviso.enviado
                ? "El cambio se guardó y se mandó el aviso por WhatsApp."
                : `El cambio se guardó. ${aviso.motivo ?? ""}`}
            </p>
          )}

          {error && (
            <p role="alert" className="mx-4 mt-4 rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
              {error}
            </p>
          )}
        </div>

        {confirmando && (
          <footer className="space-y-3 border-t p-4" role="group" aria-label="Confirmar">
            <p className="text-sm">{pregunta(confirmando, isSession).texto}</p>
            {confirmando === "cancel" && avisable && (
              <AvisarCliente bookingId={b.id} valor={avisar} onChange={setAvisar} />
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={confirmando === "cancel" ? "destructive" : "default"}
                disabled={busy || (confirmando === "cancel" && avisable && avisar === null)}
                onClick={() => void confirmar(confirmando)}
              >
                {pregunta(confirmando, isSession).si}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmando(null)}>
                No
              </Button>
            </div>
          </footer>
        )}

        {/* Barbería: un toque equivocado se puede deshacer. */}
        {!confirmando && !active && isSession && (
          <footer className="border-t p-4">
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => preguntar("reopen")}>
              <Undo2 className="h-3.5 w-3.5" /> Deshacer
            </Button>
          </footer>
        )}

        {!confirmando && active && (
          <footer className="flex flex-wrap gap-2 border-t p-4">
            <Button
              size="sm"
              variant={rescheduling ? "default" : "secondary"}
              disabled={busy}
              onClick={() => setRescheduling((r) => !r)}
            >
              <CalendarClock className="h-3.5 w-3.5" /> Reprogramar
            </Button>
            {/* Un bloqueo no se "realiza" ni tiene quien falte: solo se mueve
                o se quita. Y una cita se cierra desde su hora, no antes. */}
            {isSession && yaEmpezo && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => preguntar("realizada")}
                >
                  Realizada
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => preguntar("no_show")}
                >
                  No asistió
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              className="text-danger-text"
              onClick={() => preguntar("cancel")}
            >
              {isSession ? "Cancelar cita" : "Quitar bloqueo"}
            </Button>
          </footer>
        )}
      </aside>
    </>
  );
}

/**
 * Los huecos libres de TODA la ventana del negocio, por día. Antes eran los 12
 * primeros —con citas de 30 min, «hoy por la tarde o mañana temprano»—.
 * Se piden al abrir, no en cada refresco: antes cada evento SSE (cada cita que
 * agendaba la IA) recalculaba la disponibilidad de toda la ventana aunque
 * nadie estuviera reprogramando.
 */
/** Un horario libre; con barberos, dice de quién es. */
export type PickedSlot = DaySlot & { agenda?: { id: string; name: string } };

export function SlotPicker({
  today,
  busy,
  barberoId = null,
  title = "Mover a",
  emptyText = "No hay huecos libres para mover esta cita.",
  onCancel,
  onPick,
}: {
  today: string;
  busy: boolean;
  /** Barbería — solo los de este barbero; null ⇒ los de todos. */
  barberoId?: string | null;
  title?: string;
  emptyText?: string;
  onCancel?: () => void;
  onPick: (slot: PickedSlot) => void;
}) {
  const [slots, setSlots] = useState<PickedSlot[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);

  useEffect(() => {
    // Cerrar el panel (o cambiar de cita) cancela la consulta en vuelo.
    const abort = new AbortController();
    let alive = true;
    setSlots(null);
    setFailed(false);
    setDay(null);
    void (async () => {
      const qs = barberoId ? `?barberoId=${encodeURIComponent(barberoId)}` : "";
      const res = await fetch(`/api/calendar/availability${qs}`, {
        signal: abort.signal,
      }).catch(() => null);
      if (!alive) return;
      if (!res?.ok) {
        setFailed(true);
        setSlots([]);
        return;
      }
      const data = (await res.json().catch(() => null)) as { slots: PickedSlot[] } | null;
      if (alive) setSlots(data?.slots ?? []);
    })();
    return () => {
      alive = false;
      abort.abort();
    };
  }, [barberoId]);

  const days = useMemo(() => groupSlotsByDay(slots ?? []), [slots]);
  const selected = day ?? days[0]?.[0] ?? null;
  const times = (days.find(([d]) => d === selected)?.[1] ?? []) as PickedSlot[];

  return (
    <section className="space-y-3 border-b p-4" aria-label={title}>
      <div className="flex items-center justify-between">
        <p className="kicker">{title}</p>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-xs font-medium text-text-3 hover:text-foreground"
          >
            Cancelar
          </button>
        )}
      </div>

      {slots === null && <p className="text-sm text-text-3">Buscando huecos libres…</p>}
      {slots !== null && days.length === 0 && (
        <p className="text-sm text-text-3">
          {failed ? "No se pudo comprobar la disponibilidad. Intenta de nuevo." : emptyText}
        </p>
      )}

      {days.length > 0 && (
        <>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Días con huecos">
            {days.map(([d, list]) => {
              const h = dayHeading(d);
              const prefix = d === today ? "Hoy" : d === addDaysISO(today, 1) ? "Mañana" : h.weekday;
              return (
                <button
                  key={d}
                  type="button"
                  data-day={d}
                  onClick={() => setDay(d)}
                  aria-pressed={d === selected}
                  className={cn(
                    "flex shrink-0 flex-col items-center rounded-md border px-2.5 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft",
                    d === selected ? "border-brand bg-brand-tint text-brand-text" : "hover:bg-accent"
                  )}
                >
                  <span className="text-[11px] font-medium first-letter:uppercase">{prefix}</span>
                  <span className="text-sm font-semibold tabular-nums">
                    {h.day} {h.month}
                  </span>
                  <span className="text-[10.5px] text-text-3">{list.length} libres</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Horarios libres">
            {times.map((s) => (
              <button
                key={s.startUtc}
                type="button"
                data-start={s.startUtc}
                disabled={busy}
                onClick={() => onPick(s)}
                title={s.agenda ? `${s.time} con ${s.agenda.name}` : undefined}
                className="flex flex-col items-center rounded-md border px-1 py-1.5 font-mono text-[12.5px] transition-colors hover:border-brand hover:bg-brand-tint hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft disabled:opacity-50"
              >
                {s.time}
                {s.agenda && !barberoId && (
                  <span className="max-w-full truncate font-sans text-[10.5px] text-text-3">
                    {s.agenda.name}
                  </span>
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
