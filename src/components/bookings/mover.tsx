"use client";

import { useEffect, useState } from "react";
import type { PuedeAvisarDto } from "@/lib/aviso-cita";
import { blockStartUtc, hhmm, longDayLabel, wallClock } from "@/lib/time/calendar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SlotPicker, type ActResult, type PickedSlot } from "./booking-drawer";
import type { Booking } from "./booking-look";
import { CitasAfectadas, type CitaAfectada } from "./citas-afectadas";

const SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";

/**
 * Barbería — «Avisarle por WhatsApp». Al abrirse pregunta si se puede: si sí,
 * queda marcada (quien atiende decide); si no, dice por qué. `valor` es null
 * mientras se revisa.
 */
export function AvisarCliente({
  bookingId,
  valor,
  onChange,
}: {
  bookingId: string;
  valor: boolean | null;
  onChange: (avisar: boolean | null) => void;
}) {
  const [estado, setEstado] = useState<PuedeAvisarDto | null>(null);

  useEffect(() => {
    let vivo = true;
    onChange(null);
    setEstado(null);
    void (async () => {
      const res = await fetch(`/api/bookings/${bookingId}/aviso`).catch(() => null);
      const d = res?.ok
        ? ((await res.json().catch(() => null)) as PuedeAvisarDto | null)
        : null;
      if (!vivo) return;
      const r = d ?? { puede: false, motivo: "No se pudo revisar si se le puede avisar por WhatsApp." };
      setEstado(r);
      onChange(r.puede);
    })();
    return () => {
      vivo = false;
    };
  }, [bookingId, onChange]);

  if (!estado) return <p className="text-xs text-text-3">Revisando si se le puede avisar…</p>;
  if (!estado.puede) return <p className="text-xs text-text-2">{estado.motivo}</p>;
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={valor === true}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4"
      />
      Avisarle al cliente por WhatsApp
    </label>
  );
}

/** Mover una cita a otra hora, a otro barbero o las dos cosas. */
export function MoverCita({
  booking: b,
  barberos,
  today,
  busy,
  onCancel,
  onMover,
}: {
  booking: Booking;
  barberos: { id: string; name: string; active: boolean }[];
  today: string;
  busy: boolean;
  onCancel: () => void;
  onMover: (startUtc: string, barberoId: string | null, avisar: boolean) => Promise<ActResult>;
}) {
  const activos = barberos.filter((x) => x.active);
  const inactivo =
    b.barbero && barberos.length > 0 && !activos.some((x) => x.id === b.barbero?.id)
      ? b.barbero.name
      : null;
  // Empieza con su barbero; si ya no está activo, se ven los de todos.
  const [barberoId, setBarberoId] = useState<string | null>(
    inactivo ? null : (b.barbero?.id ?? null)
  );
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const avisable = !b.isTest && b.contact !== null;
  const [avisar, setAvisar] = useState<boolean | null>(null);

  if (slot) {
    return (
      <section className="space-y-3 border-b p-4" aria-label="Confirmar el cambio">
        <p className="text-sm">
          Mover a <strong className="font-semibold">{longDayLabel(slot.dayIso)}</strong> a las{" "}
          <strong className="font-semibold">{slot.time}</strong>
          {slot.agenda && (
            <>
              {" "}
              con <strong className="font-semibold">{slot.agenda.name}</strong>
            </>
          )}
        </p>
        {avisable && <AvisarCliente bookingId={b.id} valor={avisar} onChange={setAvisar} />}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            disabled={busy || (avisable && avisar === null)}
            onClick={async () => {
              const r = await onMover(
                slot.startUtc,
                slot.agenda?.id ?? barberoId,
                avisable && avisar === true
              );
              // Si ya no se pudo, se elige otra vez de la lista fresca.
              if (!r.ok) setSlot(null);
            }}
          >
            {busy ? "Moviendo…" : "Mover cita"}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSlot(null)}>
            Elegir otro horario
          </Button>
        </div>
      </section>
    );
  }

  return (
    <>
      {activos.length > 0 && (
        <div className="space-y-1.5 px-4 pt-4">
          <Label htmlFor="mover-barbero">Barbero</Label>
          <select
            id="mover-barbero"
            className={SELECT}
            value={barberoId ?? ""}
            disabled={busy}
            onChange={(e) => setBarberoId(e.target.value || null)}
          >
            <option value="">El que esté libre</option>
            {activos.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          {inactivo && (
            <p className="text-xs text-warning-text">
              {inactivo} ya no está activo: la cita pasará a otro barbero.
            </p>
          )}
        </div>
      )}
      <SlotPicker
        today={today}
        busy={busy}
        barberoId={barberoId}
        emptyText="No hay horarios libres. Prueba con otro barbero."
        onCancel={onCancel}
        onPick={setSlot}
      />
    </>
  );
}

/** Mover un bloqueo: a cualquier día y hora, no solo a los turnos libres. */
export function MoverBloqueo({
  booking: b,
  timezone,
  busy,
  onCancel,
  onMover,
}: {
  booking: Booking;
  timezone: string;
  busy: boolean;
  onCancel: () => void;
  onMover: (startUtc: string, aunqueHayaCitas: boolean) => Promise<ActResult>;
}) {
  const inicio = wallClock(b.scheduledAtUtc, timezone);
  const [day, setDay] = useState(inicio.day);
  const [time, setTime] = useState(hhmm(inicio.minutes));
  const [citas, setCitas] = useState<CitaAfectada[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function mover(e: React.FormEvent) {
    e.preventDefault();
    const startUtc = blockStartUtc(day, time, timezone);
    if (!startUtc) {
      setError("Esa hora no existe en la zona del negocio");
      return;
    }
    setError(null);
    const r = await onMover(startUtc, citas !== null);
    setCitas(!r.ok && r.citas ? r.citas : null);
  }

  return (
    <form onSubmit={mover} className="space-y-3 border-b p-4" aria-label="Mover el bloqueo">
      <p className="kicker">Mover a</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="mover-bloqueo-dia">Día</Label>
          <Input
            id="mover-bloqueo-dia"
            type="date"
            required
            value={day}
            disabled={busy}
            onChange={(e) => {
              setDay(e.target.value);
              setCitas(null);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mover-bloqueo-hora">Hora</Label>
          <Input
            id="mover-bloqueo-hora"
            type="time"
            required
            step={300}
            value={time}
            disabled={busy}
            onChange={(e) => {
              setTime(e.target.value);
              setCitas(null);
            }}
          />
        </div>
      </div>
      <p className="text-xs text-text-3">Conserva su duración ({b.durationMinutes} min).</p>
      {citas && <CitasAfectadas citas={citas} />}
      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={busy || !day || !time}>
          {busy ? "Moviendo…" : citas ? "Mover de todos modos" : "Mover bloqueo"}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          No mover
        </Button>
      </div>
    </form>
  );
}
