"use client";

import type { BotBlockDto } from "@/lib/analytics";
import { Section } from "./section";
import { RateCard, StatCard } from "./stat-card";

/**
 * Barbería — cómo salieron las citas del periodo (por su fecha, no por cuándo
 * se apartaron). Viene en el bloque del agente, pero se pinta aparte: hay citas
 * aunque nadie haya escrito en esos días.
 */
export function CitasSection({
  data,
  loading,
  error,
}: {
  data: BotBlockDto | null;
  loading: boolean;
  error: string | null;
}) {
  const s = data?.sessions ?? null;
  return (
    <Section
      id="citas"
      title="Citas"
      hint="Las que caen en este periodo y cómo terminaron."
      loading={loading}
      error={error}
      hasData={!!data}
      empty={!s || s.booked === 0}
      emptyText="Ninguna cita cae en este periodo."
    >
      {s && (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-5">
          <StatCard label="Citas" value={String(s.booked)} hint={pendientes(s)} />
          <StatCard label="Realizadas" value={String(s.done)} />
          <StatCard label="No llegaron" value={String(s.noShow)} />
          <StatCard label="Canceladas" value={String(s.cancelled)} />
          <RateCard label="Asistencia" rate={s.showRate} unit="con desenlace" />
        </div>
      )}
    </Section>
  );
}

/** Las citas del periodo que todavía no tienen desenlace (siguen agendadas). */
function pendientes(s: NonNullable<BotBlockDto["sessions"]>): string | undefined {
  const n = s.booked - s.done - s.noShow - s.cancelled;
  if (n <= 0) return undefined;
  return n === 1 ? "1 sin desenlace todavía" : `${n} sin desenlace todavía`;
}
