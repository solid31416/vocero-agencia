"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEvents } from "@/components/use-events";
import { ESPERA_MAX_MIN, ESPERA_MIN_MIN, ESPERA_POR_MARCAR_MIN, MARCAR_SOLA_POR_DEFECTO } from "@/lib/por-marcar";
import { longDayLabel } from "@/lib/time/calendar";
import { dayIsoInTz } from "@/lib/time/slots";
import { cn } from "@/lib/utils";
import { CitasPestanas } from "./citas-pestanas";
import type { Booking } from "./booking-look";

/**
 * Barbería — la pestaña «Por marcar»: las citas que ya pasaron su hora (más
 * la espera) y nadie marcó. Un clic: asistió o no asistió. Lo marcado se
 * puede deshacer ahí mismo.
 */

type Marca = "realizada" | "no_show";
type Fila = { cita: Booking; marca: Marca | null; ocupada: boolean; error: string | null };

/** Si se perdió un evento del tiempo real, se relee cada minuto. */
const RESPALDO_MS = 60_000;

export function PorMarcarClient({ timezone }: { timezone: string }) {
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState(false);
  // El tiempo de espera de esta barbería (lo cambia quien administra).
  const [espera, setEspera] = useState(ESPERA_POR_MARCAR_MIN);
  const [borrador, setBorrador] = useState(String(ESPERA_POR_MARCAR_MIN));
  const [puedeEditar, setPuedeEditar] = useState(false);
  // Al terminar el día, lo que nadie marcó queda como «Asistió» (se puede apagar).
  const [marcarSola, setMarcarSola] = useState(MARCAR_SOLA_POR_DEFECTO);
  const [avisoSola, setAvisoSola] = useState<{ ok: boolean; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    void fetch("/api/settings/por-marcar")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { esperaMin: number; marcarSola?: boolean; puedeEditar: boolean } | null) => {
        if (!d) return;
        setEspera(d.esperaMin);
        if (typeof d.marcarSola === "boolean") setMarcarSola(d.marcarSola);
        setBorrador(String(d.esperaMin));
        setPuedeEditar(d.puedeEditar);
      })
      .catch(() => {});
  }, []);

  const cargar = useCallback(async () => {
    const res = await fetch("/api/bookings/sin-cerrar").catch(() => null);
    if (!res?.ok) return setError(true);
    setError(false);
    const { bookings } = (await res.json()) as { bookings: Booking[] };
    setFilas((antes) => {
      // Lo recién marcado se queda a la vista (con «Deshacer») hasta recargar la página.
      const marcadas = (antes ?? []).filter((f) => f.marca && !bookings.some((b) => b.id === f.cita.id));
      return [...bookings.map((cita) => ({ cita, marca: null, ocupada: false, error: null })), ...marcadas];
    });
  }, []);

  useEffect(() => {
    void cargar();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void cargar();
    }, RESPALDO_MS);
    return () => clearInterval(t);
  }, [cargar]);

  useEvents({ onBookingUpdated: () => void cargar(), onReconnect: () => void cargar() });

  function cambiar(id: string, parcial: Partial<Fila>) {
    setFilas((fs) => fs?.map((f) => (f.cita.id === id ? { ...f, ...parcial } : f)) ?? fs);
  }

  async function marcar(f: Fila, accion: Marca | "reopen") {
    cambiar(f.cita.id, { ocupada: true, error: null });
    const res = await fetch(`/api/bookings/${f.cita.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(accion === "reopen" ? { action: "reopen" } : { action: "status", status: accion }),
    }).catch(() => null);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return cambiar(f.cita.id, { ocupada: false, error: d?.error?.message ?? "No se pudo marcar" });
    }
    cambiar(f.cita.id, { ocupada: false, marca: accion === "reopen" ? null : accion });
  }

  const pendientes = filas?.filter((f) => !f.marca).length ?? 0;
  const nueva = Number(borrador);
  const valida = Number.isInteger(nueva) && nueva >= ESPERA_MIN_MIN && nueva <= ESPERA_MAX_MIN;

  async function guardarEspera() {
    if (!valida) return;
    setGuardando(true);
    setAviso(null);
    const res = await fetch("/api/settings/por-marcar", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ esperaMin: nueva }),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) return setAviso({ ok: false, texto: "No se pudo guardar" });
    setEspera(nueva);
    setAviso({ ok: true, texto: "Guardado" });
    void cargar();
  }

  async function cambiarMarcarSola(valor: boolean) {
    setMarcarSola(valor);
    setAvisoSola(null);
    const res = await fetch("/api/settings/por-marcar", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ marcarSola: valor }),
    }).catch(() => null);
    if (!res?.ok) {
      setMarcarSola(!valor);
      return setAvisoSola({ ok: false, texto: "No se pudo guardar" });
    }
    setAvisoSola({ ok: true, texto: "Guardado" });
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="text-[17px] font-bold tracking-tight">Citas</h2>
      </header>
      <CitasPestanas activa="por_marcar" porMarcar={pendientes} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <p className="max-w-2xl text-sm text-text-2">
          Aquí llegan las citas {espera} {espera === 1 ? "minuto" : "minutos"} después de su hora. Marca si
          el cliente asistió: solo las citas realizadas cuentan para «Vuelve por tu corte» y Clientes
          frecuentes.
        </p>

        <div className="mt-3 flex max-w-2xl flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm" data-espera={espera}>
          <label htmlFor="espera-min" className="font-medium">
            ⏱️ Tiempo de espera
          </label>
          <Input
            id="espera-min"
            type="number"
            min={ESPERA_MIN_MIN}
            max={ESPERA_MAX_MIN}
            value={borrador}
            disabled={!puedeEditar || guardando}
            onChange={(e) => {
              setBorrador(e.target.value);
              setAviso(null);
            }}
            className="h-8 w-20"
          />
          <span className="text-text-2">minutos después de la hora de la cita</span>
          {puedeEditar && nueva !== espera && (
            <Button size="sm" disabled={!valida || guardando} onClick={() => void guardarEspera()}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          )}
          {aviso && (
            <span role="status" className={cn("text-xs", aviso.ok ? "text-success-text" : "text-danger-text")}>
              {aviso.texto}
            </span>
          )}
          {!valida && <span className="text-xs text-danger-text">De {ESPERA_MIN_MIN} a {ESPERA_MAX_MIN} minutos</span>}
        </div>

        <div className="mt-2 flex max-w-2xl flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm" data-marcar-sola={marcarSola}>
          <label className="flex items-center gap-2 font-medium">
            <input
              type="checkbox"
              checked={marcarSola}
              disabled={!puedeEditar}
              onChange={(e) => void cambiarMarcarSola(e.target.checked)}
              className="h-4 w-4"
            />
            ✔ Marcar «Asistió» sola al terminar el día
          </label>
          <span className="text-text-2">
            A medianoche, las citas que nadie marcó quedan como «Asistió». Tú solo marca a los que no vinieron.
          </span>
          {avisoSola && (
            <span role="status" className={cn("text-xs", avisoSola.ok ? "text-success-text" : "text-danger-text")}>
              {avisoSola.texto}
            </span>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm text-danger-text">
            No se pudieron cargar las citas.{" "}
            <button type="button" className="font-semibold underline" onClick={() => void cargar()}>
              Reintentar
            </button>
          </p>
        )}

        {filas === null ? (
          !error && <p className="mt-4 text-sm text-text-3">Cargando…</p>
        ) : filas.length === 0 ? (
          <p className="mt-6 text-sm text-text-2">✅ No hay citas por marcar.</p>
        ) : (
          <ul className="mt-4 max-w-2xl divide-y rounded-md border" data-por-marcar={pendientes}>
            {filas.map((f) => (
              <li key={f.cita.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{f.cita.contact?.name.trim() || "Sin cliente"}</p>
                  <p className="text-xs text-text-3">
                    {longDayLabel(dayIsoInTz(new Date(f.cita.scheduledAtUtc), timezone))}, {f.cita.time}
                    {f.cita.barbero?.name ? ` · con ${f.cita.barbero.name}` : ""}
                    {f.cita.servicio?.name ? ` · ${f.cita.servicio.name}` : ""}
                  </p>
                  {f.error && <p className="mt-1 text-xs text-danger-text">{f.error}</p>}
                </div>
                {f.marca ? (
                  <div className="flex items-center gap-3 text-sm">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        f.marca === "realizada" ? "bg-success-tint text-success-text" : "bg-danger-tint text-danger-text"
                      )}
                    >
                      {f.marca === "realizada" ? "Asistió" : "No asistió"}
                    </span>
                    <button
                      type="button"
                      disabled={f.ocupada}
                      onClick={() => void marcar(f, "reopen")}
                      className="text-xs text-text-2 underline underline-offset-2"
                    >
                      Deshacer
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Button size="sm" disabled={f.ocupada} onClick={() => void marcar(f, "realizada")}>
                      <Check className="mr-1 h-3.5 w-3.5" aria-hidden /> Asistió
                    </Button>
                    <Button size="sm" variant="outline" disabled={f.ocupada} onClick={() => void marcar(f, "no_show")}>
                      <X className="mr-1 h-3.5 w-3.5" aria-hidden /> No asistió
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
