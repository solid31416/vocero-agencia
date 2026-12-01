"use client";

import { useEffect, useState } from "react";
import { blockStartUtc } from "@/lib/time/calendar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CitasAfectadas, citasDelError, type CitaAfectada } from "./citas-afectadas";

/**
 * 215 — Bloquear un horario: para compromisos que viven fuera del CRM. Ese
 * tiempo deja de ofrecerse. Se abre desde la barra o tocando un hueco vacío de
 * la rejilla, ya con ese día y esa hora.
 */

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 300, 360, 480, 600];

function durationLabel(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function BlockDialog({
  initialDay,
  initialTime,
  timezone,
  barberos = [],
  barberoInicial = null,
  onCancel,
  onCreated,
}: {
  initialDay: string;
  initialTime: string;
  timezone: string;
  /** Barbería — a quién se bloquea; vacío o «Toda la barbería» ⇒ a todos. */
  barberos?: { id: string; name: string; active: boolean }[];
  barberoInicial?: string | null;
  onCancel: () => void;
  onCreated: (day: string) => void;
}) {
  const activos = barberos.filter((b) => b.active);
  const [barberoId, setBarberoId] = useState<string>(
    barberoInicial && activos.some((b) => b.id === barberoInicial) ? barberoInicial : ""
  );
  const [day, setDay] = useState(initialDay);
  const [time, setTime] = useState(initialTime);
  const [minutes, setMinutes] = useState(60);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Barbería — las citas que ya hay en ese horario: se ven antes de bloquearlo.
  const [citas, setCitas] = useState<CitaAfectada[] | null>(null);
  useEffect(() => setCitas(null), [barberoId, day, time, minutes]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // El día y la hora son del NEGOCIO, no del navegador (antes, `new Date()`
    // sobre un datetime-local bloqueaba la hora del reloj de quien miraba).
    const startUtc = blockStartUtc(day, time, timezone);
    if (!startUtc) {
      setError("Esa hora no existe en la zona del negocio");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "block",
        startUtc,
        durationMinutes: minutes,
        notes: notes.trim() || null,
        barberoId: barberoId || null,
        aunqueHayaCitas: citas !== null,
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.status !== 201) {
      const data = (await res?.json().catch(() => null)) as Parameters<typeof citasDelError>[0];
      const enEseHorario = citasDelError(data);
      setCitas(enEseHorario);
      if (enEseHorario) return;
      setError(data?.error?.message ?? "No se pudo bloquear ese horario");
      return;
    }
    onCreated(day);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bloquear-titulo"
      onClick={onCancel}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm space-y-4 rounded-lg border bg-popover p-5 shadow-pop"
      >
        <div>
          <h3 id="bloquear-titulo" className="text-[16px] font-bold">
            Bloquear horario
          </h3>
          <p className="mt-1 text-sm text-text-3">
            Para compromisos que viven fuera del CRM: ese tiempo deja de ofrecerse.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="bloqueo-dia">Día</Label>
            <Input id="bloqueo-dia" type="date" required value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bloqueo-hora">Hora</Label>
            <Input
              id="bloqueo-hora"
              type="time"
              required
              step={300}
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="bloqueo-duracion">Duración</Label>
          <select
            id="bloqueo-duracion"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft"
          >
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {durationLabel(d)}
              </option>
            ))}
          </select>
        </div>

        {activos.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="bloqueo-barbero">A quién</Label>
            <select
              id="bloqueo-barbero"
              value={barberoId}
              onChange={(e) => setBarberoId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft"
            >
              <option value="">Toda la barbería</option>
              {activos.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="bloqueo-nota">Motivo (opcional)</Label>
          <Input
            id="bloqueo-nota"
            value={notes}
            maxLength={120}
            placeholder="Hora de comida"
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <p className="text-xs text-text-3">Hora de la zona del negocio ({timezone}).</p>

        {citas && <CitasAfectadas citas={citas} />}

        {error && (
          <p role="alert" className="text-sm text-danger-text">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy || !day || !time}>
            {busy ? "Bloqueando…" : citas ? "Bloquear de todos modos" : "Bloquear"}
          </Button>
        </div>
      </form>
    </div>
  );
}
