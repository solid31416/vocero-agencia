"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, ChevronLeft, Loader2, Scissors, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pesos } from "@/lib/pesos";
import { etiquetaDia, porDia, unaPorHora, type HorarioPublico } from "@/lib/reservas";

/**
 * Barbería — la página pública de reservas. Pensada para el celular: el
 * cliente llega desde Instagram o Google, elige servicio, barbero (o «el que
 * esté libre»), día y hora, deja su nombre y su WhatsApp, y queda agendado.
 */

type Info = {
  negocio: { nombre: string; logo: boolean; color: string };
  servicios: { id: string; name: string; description: string | null; priceCents: number; durationMinutes: number }[];
  barberos: { id: string; name: string; description: string | null }[];
  timezone: string;
};

type Cita = { dayIso: string; time: string; servicio: string; barbero: string | null };

const CUALQUIERA = "__cualquiera__";

export function ReservarClient({ info }: { info: Info }) {
  const [servicioId, setServicioId] = useState<string | null>(info.servicios.length === 1 ? info.servicios[0]!.id : null);
  const [barberoId, setBarberoId] = useState<string | null>(info.barberos.length <= 1 ? CUALQUIERA : null);
  const [horarios, setHorarios] = useState<HorarioPublico[] | null>(null);
  const [dia, setDia] = useState<string | null>(null);
  const [hora, setHora] = useState<HorarioPublico | null>(null);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [sitio, setSitio] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cita, setCita] = useState<Cita | null>(null);

  const servicio = info.servicios.find((s) => s.id === servicioId) ?? null;

  useEffect(() => {
    if (!servicioId || !barberoId) return;
    let vivo = true;
    setHorarios(null);
    setHora(null);
    const q = barberoId === CUALQUIERA ? "" : `?barberoId=${encodeURIComponent(barberoId)}`;
    fetch(`/api/reservar/horarios${q}`)
      .then((r) => (r.ok ? r.json() : { horarios: [] }))
      .then((d: { horarios: HorarioPublico[] }) => {
        if (!vivo) return;
        const lista = barberoId === CUALQUIERA ? unaPorHora(d.horarios) : d.horarios;
        setHorarios(lista);
        setDia((actual) => (actual && lista.some((h) => h.dayIso === actual) ? actual : (lista[0]?.dayIso ?? null)));
      })
      .catch(() => vivo && setHorarios([]));
    return () => {
      vivo = false;
    };
  }, [servicioId, barberoId]);

  const dias = useMemo(() => porDia(horarios ?? []), [horarios]);
  const horasDelDia = dias.find((d) => d.dayIso === dia)?.horas ?? [];

  async function confirmar(e: React.FormEvent) {
    e.preventDefault();
    if (!servicio || !hora) return;
    setEnviando(true);
    setError(null);
    const res = await fetch("/api/reservar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        servicioId: servicio.id,
        barberoId: hora.barbero?.id ?? null,
        startUtc: hora.startUtc,
        nombre,
        telefono,
        sitio,
      }),
    }).catch(() => null);
    setEnviando(false);
    const d = (await res?.json().catch(() => null)) as
      | { cita?: Cita; error?: { message?: string; code?: string } }
      | null;
    if (!res?.ok || !d?.cita) {
      setError(d?.error?.message ?? "No se pudo apartar. Revisa tu conexión e intenta de nuevo.");
      if (d?.error?.code === "ocupado") {
        // Se refrescan las horas: la que eligió ya no está.
        setHora(null);
        setBarberoId((b) => b);
        setHorarios(null);
        const q = barberoId && barberoId !== CUALQUIERA ? `?barberoId=${encodeURIComponent(barberoId)}` : "";
        const r = await fetch(`/api/reservar/horarios${q}`).catch(() => null);
        const j = (await r?.json().catch(() => null)) as { horarios: HorarioPublico[] } | null;
        setHorarios(barberoId === CUALQUIERA ? unaPorHora(j?.horarios ?? []) : (j?.horarios ?? []));
      }
      return;
    }
    setCita(d.cita);
  }

  const encabezado = (
    <header className="flex items-center gap-3 border-b bg-card px-4 py-4">
      {info.negocio.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/api/branding/favicon" alt="" className="h-11 w-11 rounded-xl object-cover" />
      ) : (
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Scissors className="h-5 w-5" aria-hidden />
        </span>
      )}
      <div className="min-w-0">
        <h1 className="truncate text-lg font-bold tracking-tight">{info.negocio.nombre}</h1>
        <p className="text-xs text-muted-foreground">Reserva tu cita en un minuto</p>
      </div>
    </header>
  );

  if (cita) {
    const { semana, dia: d } = etiquetaDia(cita.dayIso);
    return (
      <main className="min-h-dvh bg-background" data-reservar-listo>
        {encabezado}
        <div className="mx-auto max-w-md space-y-4 p-6 text-center">
          <CalendarCheck className="mx-auto h-12 w-12 text-success-text" aria-hidden />
          <h2 className="text-xl font-bold">¡Listo, {nombre.trim().split(/\s+/)[0]}!</h2>
          <p className="text-base">
            Tu cita de <strong>{cita.servicio}</strong>
            {cita.barbero ? (
              <>
                {" "}
                con <strong>{cita.barbero}</strong>
              </>
            ) : null}{" "}
            quedó apartada el{" "}
            <strong>
              {semana} {d}
            </strong>{" "}
            a las <strong>{cita.time}</strong>.
          </p>
          <p className="text-sm text-muted-foreground">
            Si necesitas cambiarla, escríbenos por WhatsApp. ¡Te esperamos! 💈
          </p>
        </div>
      </main>
    );
  }

  const seccion = "space-y-3 rounded-xl border bg-card p-4";
  return (
    <main className="min-h-dvh bg-background pb-10" data-reservar>
      {encabezado}
      <div className="mx-auto max-w-md space-y-4 p-4">
        {info.servicios.length === 0 ? (
          <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
            Todavía no hay servicios para reservar en línea. Escríbenos por WhatsApp.
          </p>
        ) : (
          <section className={seccion} aria-labelledby="r-servicio">
            <h2 id="r-servicio" className="font-semibold">
              1. ¿Qué te vas a hacer?
            </h2>
            <div className="grid gap-2">
              {info.servicios.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={servicioId === s.id}
                  onClick={() => setServicioId(s.id)}
                  className={cn(
                    "flex items-center justify-between rounded-lg border px-3 py-3 text-left",
                    servicioId === s.id ? "border-primary bg-brand-tint" : "hover:bg-accent"
                  )}
                  data-servicio={s.name}
                >
                  <span>
                    <span className="block font-medium">{s.name}</span>
                    <span className="block text-xs text-muted-foreground">{s.durationMinutes} min</span>
                  </span>
                  <span className="font-semibold tabular-nums">{pesos(s.priceCents)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {servicio && info.barberos.length > 1 && (
          <section className={seccion} aria-labelledby="r-barbero">
            <h2 id="r-barbero" className="font-semibold">
              2. ¿Con quién?
            </h2>
            <div className="flex flex-wrap gap-2">
              {[{ id: CUALQUIERA, name: "El que esté libre" }, ...info.barberos].map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={barberoId === b.id}
                  onClick={() => setBarberoId(b.id)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-sm",
                    barberoId === b.id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent"
                  )}
                  data-barbero={b.name}
                >
                  <User className="h-4 w-4" aria-hidden /> {b.name}
                </button>
              ))}
            </div>
          </section>
        )}

        {servicio && barberoId && (
          <section className={seccion} aria-labelledby="r-hora">
            <h2 id="r-hora" className="font-semibold">
              {info.barberos.length > 1 ? "3" : "2"}. ¿Cuándo?
            </h2>
            {horarios === null ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Buscando horarios…
              </p>
            ) : dias.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No quedan horarios libres{barberoId !== CUALQUIERA ? " con este barbero" : ""} en los próximos días. Prueba
                con otro barbero o escríbenos por WhatsApp.
              </p>
            ) : (
              <>
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Día">
                  {dias.map((d) => {
                    const e = etiquetaDia(d.dayIso);
                    return (
                      <button
                        key={d.dayIso}
                        type="button"
                        aria-pressed={dia === d.dayIso}
                        onClick={() => {
                          setDia(d.dayIso);
                          setHora(null);
                        }}
                        className={cn(
                          "flex min-w-16 shrink-0 flex-col items-center rounded-lg border px-2 py-2 text-sm",
                          dia === d.dayIso ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent"
                        )}
                        data-dia={d.dayIso}
                      >
                        <span className="text-xs capitalize">{e.semana}</span>
                        <span className="font-medium">{e.dia}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label="Hora">
                  {horasDelDia.map((h) => (
                    <button
                      key={`${h.startUtc}-${h.barbero?.id ?? ""}`}
                      type="button"
                      aria-pressed={hora?.startUtc === h.startUtc}
                      onClick={() => setHora(h)}
                      className={cn(
                        "rounded-lg border py-2 text-sm tabular-nums",
                        hora?.startUtc === h.startUtc ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent"
                      )}
                      data-hora={h.time}
                    >
                      {h.time}
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {servicio && hora && (
          <form className={seccion} onSubmit={(e) => void confirmar(e)} aria-labelledby="r-datos">
            <h2 id="r-datos" className="font-semibold">
              {info.barberos.length > 1 ? "4" : "3"}. Tus datos
            </h2>
            <p className="text-sm text-muted-foreground">
              {servicio.name} · {etiquetaDia(hora.dayIso).semana} {etiquetaDia(hora.dayIso).dia} a las {hora.time}
              {hora.barbero ? ` con ${hora.barbero.name}` : ""} · {pesos(servicio.priceCents)}
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="r-nombre">Tu nombre</Label>
              <Input id="r-nombre" autoComplete="name" required minLength={2} maxLength={80} value={nombre} onChange={(e) => setNombre(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="r-telefono">Tu WhatsApp</Label>
              <Input
                id="r-telefono"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="81 1234 5678"
                required
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
              />
            </div>
            {/* Trampa para bots: fuera de la vista y del teclado. */}
            <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
              <label htmlFor="r-sitio">Sitio web</label>
              <input id="r-sitio" tabIndex={-1} autoComplete="off" value={sitio} onChange={(e) => setSitio(e.target.value)} />
            </div>
            {error && (
              <p role="alert" className="text-sm text-danger-text">
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setHora(null)} aria-label="Cambiar la hora">
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button type="submit" className="flex-1" disabled={enviando}>
                {enviando ? "Apartando…" : "Apartar mi cita"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
