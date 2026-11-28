"use client";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * El horario de la semana: qué días abre y en qué franjas. Lo usan el horario
 * de la barbería (Ajustes → Horario) y el de cada barbero.
 */

export type Interval = { start: string; end: string };
export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type WeeklyHours = Partial<Record<DayKey, Interval[]>>;

export const DAYS: { key: DayKey; label: string; short: string }[] = [
  { key: "mon", label: "Lunes", short: "Lun" },
  { key: "tue", label: "Martes", short: "Mar" },
  { key: "wed", label: "Miércoles", short: "Mié" },
  { key: "thu", label: "Jueves", short: "Jue" },
  { key: "fri", label: "Viernes", short: "Vie" },
  { key: "sat", label: "Sábado", short: "Sáb" },
  { key: "sun", label: "Domingo", short: "Dom" },
];

const DEFAULT_INTERVAL: Interval = { start: "10:00", end: "20:00" };

/** "Lun–Vie 10:00–20:00 · Sáb 09:00–15:00" en una línea, para las listas. */
/**
 * "Lun–Vie 10:00–20:00 · Sáb 10:00–15:00": los días SEGUIDOS con el mismo
 * horario van juntos, para que siete días iguales no ocupen cuatro renglones.
 */
export function resumenHorario(h: WeeklyHours): string {
  const tramos = (k: DayKey) => (h[k] ?? []).map((i) => `${i.start}–${i.end}`).join(", ");
  const partes: string[] = [];
  let i = 0;
  while (i < DAYS.length) {
    const texto = tramos(DAYS[i]!.key);
    let j = i;
    while (j + 1 < DAYS.length && tramos(DAYS[j + 1]!.key) === texto) j++;
    if (texto) {
      const dias = i === j ? DAYS[i]!.short : `${DAYS[i]!.short}–${DAYS[j]!.short}`;
      partes.push(`${dias} ${texto}`);
    }
    i = j + 1;
  }
  return partes.length > 0 ? partes.join(" · ") : "Sin días abiertos";
}

export function HorarioSemanal({
  value,
  onChange,
}: {
  value: WeeklyHours;
  onChange: (next: WeeklyHours) => void;
}) {
  function toggleDay(day: DayKey) {
    const next = { ...value };
    if ((value[day] ?? []).length > 0) delete next[day];
    else next[day] = [{ ...DEFAULT_INTERVAL }];
    onChange(next);
  }

  function setIntervalAt(day: DayKey, index: number, patch: Partial<Interval>) {
    const intervals = [...(value[day] ?? [])];
    const current = intervals[index];
    if (!current) return;
    intervals[index] = { ...current, ...patch };
    onChange({ ...value, [day]: intervals });
  }

  function addInterval(day: DayKey) {
    onChange({
      ...value,
      [day]: [...(value[day] ?? []), { start: "16:00", end: "20:00" }],
    });
  }

  function removeInterval(day: DayKey, index: number) {
    const intervals = (value[day] ?? []).filter((_, i) => i !== index);
    const next = { ...value };
    if (intervals.length === 0) delete next[day];
    else next[day] = intervals;
    onChange(next);
  }

  return (
    <div className="space-y-3">
      {DAYS.map((day) => {
        const intervals = value[day.key] ?? [];
        const open = intervals.length > 0;
        return (
          <div
            key={day.key}
            className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3"
          >
            <button
              type="button"
              onClick={() => toggleDay(day.key)}
              aria-pressed={open}
              className={cn(
                "w-24 shrink-0 rounded-sm px-2 py-1 text-left text-sm font-medium transition-colors sm:mt-1",
                open ? "bg-brand-tint text-brand-text" : "text-text-3 hover:bg-accent"
              )}
            >
              {day.label}
            </button>
            <div className="flex-1 space-y-1.5">
              {!open && <span className="text-sm text-text-3">Cerrado</span>}
              {intervals.map((iv, i) => (
                <div key={i} className="flex items-center gap-2">
                  <Input
                    type="time"
                    aria-label={`${day.label}: desde`}
                    value={iv.start}
                    onChange={(e) => setIntervalAt(day.key, i, { start: e.target.value })}
                    className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                  />
                  <span className="text-text-3">a</span>
                  <Input
                    type="time"
                    aria-label={`${day.label}: hasta`}
                    value={iv.end}
                    onChange={(e) => setIntervalAt(day.key, i, { end: e.target.value })}
                    className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                  />
                  <button
                    type="button"
                    onClick={() => removeInterval(day.key, i)}
                    className="text-sm text-text-3 hover:text-foreground"
                    aria-label="Quitar franja"
                  >
                    ×
                  </button>
                </div>
              ))}
              {open && (
                <button
                  type="button"
                  onClick={() => addInterval(day.key)}
                  className="text-xs text-brand-text hover:underline"
                >
                  + otra franja (p. ej. después de comer)
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
