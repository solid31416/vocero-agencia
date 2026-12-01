"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pesos } from "@/lib/pesos";
import { telefonoCompleto, telefonoConPais } from "@/lib/telefono";
import { longDayLabel } from "@/lib/time/calendar";
import { cn } from "@/lib/utils";
import { SlotPicker, type PickedSlot } from "./booking-drawer";

/**
 * Barbería — Agendar a mano: el cliente que llama o llega al local. Se elige
 * (o se da de alta) al cliente, el barbero, el servicio y un horario libre.
 * Pasa por las mismas reglas que la IA: re-validación al confirmar y el
 * candado de la base contra la doble reserva.
 */

export type BarberoOpcion = { id: string; name: string; active: boolean };
export type ServicioOpcion = {
  id: string;
  name: string;
  priceCents: number;
  durationMinutes: number;
  active: boolean;
};

type Cliente = { id: string; name: string; phone: string | null };

const SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";

export function NuevaCitaDialog({
  today,
  barberos,
  servicios,
  barberoInicial,
  onCancel,
  onCreated,
}: {
  today: string;
  barberos: BarberoOpcion[];
  servicios: ServicioOpcion[];
  barberoInicial: string | null;
  onCancel: () => void;
  onCreated: (startUtc: string) => void;
}) {
  const activos = barberos.filter((b) => b.active);
  const [modo, setModo] = useState<"buscar" | "nuevo">("buscar");
  const [q, setQ] = useState("");
  const [resultados, setResultados] = useState<Cliente[]>([]);
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [barberoId, setBarberoId] = useState<string | null>(
    barberoInicial && activos.some((b) => b.id === barberoInicial) ? barberoInicial : null
  );
  const [servicioId, setServicioId] = useState<string>("");
  const [slot, setSlot] = useState<PickedSlot | null>(null);
  const [notas, setNotas] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  // Búsqueda de clientes con una pausa corta: no una consulta por tecla.
  useEffect(() => {
    if (modo !== "buscar" || q.trim().length < 2) {
      setResultados([]);
      return;
    }
    const abort = new AbortController();
    const t = window.setTimeout(() => {
      void (async () => {
        const res = await fetch(`/api/contacts?q=${encodeURIComponent(q.trim())}`, {
          signal: abort.signal,
        }).catch(() => null);
        if (!res?.ok) return;
        const d = (await res.json().catch(() => null)) as { contacts: Cliente[] } | null;
        setResultados((d?.contacts ?? []).slice(0, 6));
      })();
    }, 250);
    return () => {
      window.clearTimeout(t);
      abort.abort();
    };
  }, [q, modo]);

  // Cambiar de barbero invalida el horario elegido: era de otro.
  useEffect(() => setSlot(null), [barberoId]);

  function elegir(c: Cliente) {
    setCliente(c);
    setModo("buscar");
  }

  async function asegurarCliente(): Promise<string | null> {
    if (modo === "buscar") return cliente?.id ?? null;
    const res = await fetch("/api/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: nombre.trim(), phone: telefonoConPais(telefono) }),
    }).catch(() => null);
    const d = (await res?.json().catch(() => null)) as {
      error?: { message?: string };
      contact?: Cliente;
    } | null;
    if (res?.status === 409 && d?.contact) {
      // Ya estaba: se deja elegido y quien agenda revisa que sea la persona.
      elegir(d.contact);
      setError(`Ese teléfono ya es de ${d.contact.name}. Si es la misma persona, toca «Agendar» otra vez.`);
      return null;
    }
    if (res?.status !== 201 || !d?.contact) {
      setError(d?.error?.message ?? "No se pudo dar de alta al cliente");
      return null;
    }
    // Ya quedó dado de alta: si el horario falla, el siguiente intento lo usa.
    elegir(d.contact);
    return d.contact.id;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!slot) {
      setError("Elige un horario");
      return;
    }
    setBusy(true);
    setError(null);
    const contactId = await asegurarCliente();
    if (!contactId) {
      setBusy(false);
      if (modo === "buscar") setError("Elige un cliente de la lista");
      return;
    }
    const res = await fetch("/api/bookings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "session",
        contactId,
        startUtc: slot.startUtc,
        barberoId: slot.agenda?.id ?? barberoId,
        servicioId: servicioId || null,
        notes: notas.trim() || null,
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.status !== 201) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(d?.error?.message ?? "No se pudo agendar");
      // Si el horario se ocupó, se vuelve a elegir de la lista fresca.
      setSlot(null);
      return;
    }
    onCreated(slot.startUtc);
  }

  const clienteListo =
    modo === "buscar"
      ? cliente !== null
      : nombre.trim().length > 0 && telefonoCompleto(telefono);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nueva-cita-titulo"
      onClick={onCancel}
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-md space-y-4 overflow-y-auto rounded-lg border bg-popover p-5 shadow-pop"
      >
        <h3 id="nueva-cita-titulo" className="text-[16px] font-bold">
          Nueva cita
        </h3>

        {/* Cliente */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Cliente</Label>
            <button
              type="button"
              className="text-xs font-medium text-brand-text hover:underline"
              onClick={() => {
                setModo(modo === "buscar" ? "nuevo" : "buscar");
                setCliente(null);
                setError(null);
              }}
            >
              {modo === "buscar" ? "+ Cliente nuevo" : "Buscar cliente"}
            </button>
          </div>
          {modo === "buscar" ? (
            cliente ? (
              <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span>
                  <strong className="font-semibold">{cliente.name}</strong>
                  {cliente.phone && <span className="text-text-3"> · {cliente.phone}</span>}
                </span>
                <button
                  type="button"
                  className="text-xs text-text-3 hover:text-foreground"
                  onClick={() => setCliente(null)}
                >
                  Cambiar
                </button>
              </div>
            ) : (
              <>
                <Input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Nombre o teléfono"
                  aria-label="Buscar cliente"
                />
                {resultados.length > 0 && (
                  <ul className="divide-y rounded-md border text-sm">
                    {resultados.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => setCliente(c)}
                          className="w-full px-3 py-2 text-left hover:bg-accent"
                        >
                          <span className="font-medium">{c.name}</span>
                          {c.phone && <span className="text-text-3"> · {c.phone}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {q.trim().length >= 2 && resultados.length === 0 && (
                  <p className="text-xs text-text-3">
                    Sin resultados. Usa «+ Cliente nuevo» para darlo de alta.
                  </p>
                )}
              </>
            )
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Input
                autoFocus
                value={nombre}
                maxLength={120}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre"
                aria-label="Nombre del cliente"
              />
              <Input
                value={telefono}
                inputMode="tel"
                onChange={(e) => setTelefono(e.target.value)}
                placeholder="811 234 5678"
                aria-label="Teléfono del cliente"
              />
              <p className="col-span-2 text-xs text-text-3">
                El de su WhatsApp. De México, con 10 dígitos basta; de otro
                país, empieza con + y su código.
              </p>
            </div>
          )}
        </div>

        {/* Barbero y servicio */}
        <div className={cn("grid gap-3", activos.length > 0 && servicios.length > 0 && "grid-cols-2")}>
          {activos.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="cita-barbero">Barbero</Label>
              <select
                id="cita-barbero"
                className={SELECT}
                value={barberoId ?? ""}
                onChange={(e) => setBarberoId(e.target.value || null)}
              >
                <option value="">El que esté libre</option>
                {activos.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {servicios.some((s) => s.active) && (
            <div className="space-y-1.5">
              <Label htmlFor="cita-servicio">Servicio</Label>
              <select
                id="cita-servicio"
                className={SELECT}
                value={servicioId}
                onChange={(e) => setServicioId(e.target.value)}
              >
                <option value="">Sin especificar</option>
                {servicios
                  .filter((s) => s.active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {pesos(s.priceCents)}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>

        {/* Horario */}
        <div className="rounded-md border">
          {slot ? (
            <div className="flex items-center justify-between p-4 text-sm">
              <span className="first-letter:uppercase">
                <strong className="font-semibold">{longDayLabel(slot.dayIso)}</strong> a las{" "}
                <strong className="font-semibold">{slot.time}</strong>
                {slot.agenda && <> con {slot.agenda.name}</>}
              </span>
              <button
                type="button"
                className="text-xs text-text-3 hover:text-foreground"
                onClick={() => setSlot(null)}
              >
                Cambiar
              </button>
            </div>
          ) : (
            <SlotPicker
              today={today}
              busy={busy}
              barberoId={barberoId}
              title="Horario"
              emptyText="No hay horarios libres. Revisa el horario o elige a otro barbero."
              onPick={setSlot}
            />
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="cita-notas">Notas (opcional)</Label>
          <Input
            id="cita-notas"
            value={notas}
            maxLength={300}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Fade bajo, trae foto de referencia"
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-danger-text">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy || !slot || !clienteListo}>
            {busy ? "Agendando…" : "Agendar"}
          </Button>
        </div>
      </form>
    </div>
  );
}
