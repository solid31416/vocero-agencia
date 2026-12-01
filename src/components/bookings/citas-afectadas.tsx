/**
 * Barbería — las citas que caen dentro de un bloqueo. Se enseñan antes de
 * guardarlo: el bloqueo no las mueve ni las cancela.
 */

export type CitaAfectada = {
  startUtc: string;
  label: string;
  paraQuien: string | null;
  cliente?: string;
};

type RespuestaDeError = {
  error?: { code?: string; message?: string };
  bookings?: CitaAfectada[];
} | null;

/** Las citas del 409 `affects_bookings`; null si el error es otro. */
export function citasDelError(data: RespuestaDeError | undefined): CitaAfectada[] | null {
  return data?.error?.code === "affects_bookings" ? (data.bookings ?? []) : null;
}

export function CitasAfectadas({ citas }: { citas: CitaAfectada[] }) {
  return (
    <div role="alert" className="space-y-2 rounded-sm bg-warning-tint px-3 py-2 text-sm text-warning-text">
      <p>
        {citas.length === 1
          ? "Hay una cita en ese horario. El bloqueo no la mueve ni la cancela:"
          : `Hay ${citas.length} citas en ese horario. El bloqueo no las mueve ni las cancela:`}
      </p>
      <ul className="max-h-32 list-disc space-y-0.5 overflow-y-auto pl-4">
        {citas.map((c, i) => (
          <li key={`${c.startUtc}-${i}`}>
            <strong className="font-semibold">{c.cliente ?? "Sin cliente"}</strong>
            {c.paraQuien ? ` (para ${c.paraQuien})` : ""}: {c.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
