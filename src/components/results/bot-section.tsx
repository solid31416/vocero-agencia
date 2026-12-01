"use client";

import type { BotBlockDto } from "@/lib/analytics";
import { BarChart } from "./bar-chart";
import { Rate, Section, Subhead } from "./section";
import { RateCard, StatCard } from "./stat-card";

/**
 * 019 — El trabajo del agente: si contesta, qué tan rápido y cuándo pasa a un
 * humano. Todo sobre las conversaciones que empezaron en el periodo, sin las
 * del Laboratorio. Barbería — las citas van en su propia sección.
 */
export function BotSection({
  data,
  loading,
  error,
}: {
  data: BotBlockDto | null;
  loading: boolean;
  error: string | null;
}) {
  return (
    <Section
      id="agente"
      title="El agente"
      hint="Si contesta, qué tan rápido y cuándo pasa la conversación a un humano."
      loading={loading}
      error={error}
      hasData={!!data}
      empty={data?.conversations === 0}
      emptyText="Todavía no hay conversaciones en este periodo."
    >
      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <StatCard label="Conversaciones nuevas" value={String(data.conversations)} />
            <RateCard
              label="Contestó el agente"
              rate={data.aiReplyRate}
              unit="con mensaje del cliente"
            />
            <StatCard
              label="Primera respuesta"
              value={
                data.firstResponseSeconds === null
                  ? "—"
                  : formatSegundos(data.firstResponseSeconds)
              }
              hint={
                data.firstResponseSample === 0
                  ? "el agente aún no ha contestado a nadie"
                  : `mediana de ${data.firstResponseSample} conversaciones`
              }
            />
            <RateCard
              label="Pasaron a un humano"
              rate={data.handoffRate}
              unit="conversaciones"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <Subhead>Por qué pasó a un humano</Subhead>
              <BarChart
                items={data.handoffs}
                emptyText="Ninguna conversación del periodo pasó a un humano."
              />
            </div>

            <div>
              <Subhead>Ficha del prospecto</Subhead>
              {data.fichaCoverage === null ? (
                // `null` NO es 0 %: es que el agente de esta instancia no escribe
                // ficha. Enseñar 0 % sería acusarlo de no hacer algo que nunca se
                // le pidió.
                <p className="text-sm text-text-3">
                  Nadie está llenando la ficha de los prospectos. La escribe un cerebro
                  externo (<code className="font-mono text-xs">PUT /api/bot/ficha</code>) o
                  tu equipo desde el panel de la conversación.
                </p>
              ) : (
                <>
                  <p className="text-sm">
                    <Rate rate={data.fichaCoverage} unit="contactos nuevos" />
                  </p>
                  <p className="mt-1 text-xs text-text-3">
                    De los contactos que llegaron en este periodo, a cuántos les sacó datos.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </Section>
  );
}

/** Segundos en algo que se lee de un vistazo. */
export function formatSegundos(s: number): string {
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.round((s / 3600) * 10) / 10} h`;
}
