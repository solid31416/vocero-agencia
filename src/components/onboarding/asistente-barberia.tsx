"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ImageUp, MapPin, Plus, MessageCircle, Scissors, Store, Users, Clock, PartyPopper, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumeroInput } from "@/components/ui/numero-input";
import { CamposLocal, problemaDeLocal } from "@/components/barberia/campos-local";
import { PasoConexiones } from "@/components/onboarding/paso-conexiones";
import { pesos } from "@/lib/caja";
import { tieneDatosLocal, type DatosLocal } from "@/lib/datos-local";
import type { EstadoArranque } from "@/server/barberia/arranque";
import type { EstadoConexiones } from "@/server/barberia/conexiones";
import type { WeekdayKey } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";

/**
 * Barbería — el asistente de arranque. Los cuatro primeros pasos dejan la
 * barbería lista para agendar y cobrar, sin salir de la pantalla; guardan con
 * las mismas rutas que Ajustes (marca, barberos, servicios, horario), así que
 * lo que se hace aquí se ve y se cambia después allá. «Datos del local»
 * (opcional) es lo que el agente contesta de la dirección, los pagos y las
 * reglas; «WhatsApp y agente» dice qué falta para que agende solo. Ninguno de
 * los dos detiene el arranque.
 */

/** Lo indispensable: sin esto la barbería no puede agendar. */
type PasoBase = "negocio" | "barberos" | "servicios" | "horario";
type PasoKey = PasoBase | "local" | "conexiones" | "listo";
const TODOS: { key: PasoKey; titulo: string; icono: typeof Store }[] = [
  { key: "negocio", titulo: "Tu barbería", icono: Store },
  { key: "barberos", titulo: "Barberos", icono: Users },
  { key: "servicios", titulo: "Servicios", icono: Scissors },
  { key: "horario", titulo: "Horario", icono: Clock },
  { key: "local", titulo: "Datos del local", icono: MapPin },
  { key: "conexiones", titulo: "WhatsApp y agente", icono: MessageCircle },
  { key: "listo", titulo: "¡Listo!", icono: PartyPopper },
];
/** El paso de conexiones es técnico: sin sus datos (no es power user), no existe. */
const pasosPara = (conexiones: EstadoConexiones | null) =>
  conexiones ? TODOS : TODOS.filter((p) => p.key !== "conexiones");
const esBase = (k: PasoKey): k is PasoBase => k !== "local" && k !== "conexiones" && k !== "listo";

/** Lo que cobra una barbería típica en México: se ajusta antes de agregar. */
const SUGERIDOS = [
  { name: "Corte de cabello", priceCents: 20000, durationMinutes: 30 },
  { name: "Barba", priceCents: 15000, durationMinutes: 20 },
  { name: "Corte y barba", priceCents: 30000, durationMinutes: 50 },
  { name: "Corte de niño", priceCents: 15000, durationMinutes: 30 },
  { name: "Diseño de ceja", priceCents: 5000, durationMinutes: 10 },
];

const DIAS: { key: WeekdayKey; corto: string }[] = [
  { key: "mon", corto: "Lun" },
  { key: "tue", corto: "Mar" },
  { key: "wed", corto: "Mié" },
  { key: "thu", corto: "Jue" },
  { key: "fri", corto: "Vie" },
  { key: "sat", corto: "Sáb" },
  { key: "sun", corto: "Dom" },
];

async function enviar(url: string, method: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  if (res?.ok) return null;
  const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
  return d?.error?.message ?? "No se pudo guardar. Revisa tu conexión e intenta de nuevo.";
}

export function AsistenteBarberia({
  estado,
  local,
  conexiones,
  reservasUrl,
  caja,
}: {
  estado: EstadoArranque;
  local: DatosLocal;
  /** null = quien mira no es power user. */
  conexiones: EstadoConexiones | null;
  reservasUrl: string | null;
  caja: boolean;
}) {
  const router = useRouter();
  const PASOS = pasosPara(conexiones);
  const conectado = conexiones?.completo ?? true;
  const conLocal = tieneDatosLocal(local);
  // Primero lo indispensable; después, lo que falte para el agente. Los datos
  // del local no: quien los dejó para después no vuelve a caer ahí cada vez.
  const primero: PasoKey =
    PASOS.find((p) => esBase(p.key) && !estado[p.key].listo)?.key ?? (conectado ? "listo" : "conexiones");
  const [paso, setPaso] = useState<PasoKey>(primero);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const hecho = (k: PasoKey) => {
    if (esBase(k)) return estado[k].listo;
    if (k === "local") return conLocal;
    return k === "conexiones" ? conectado : estado.completo && conectado;
  };
  const indice = PASOS.findIndex((p) => p.key === paso);
  const siguiente = () => setPaso(PASOS[Math.min(indice + 1, PASOS.length - 1)]!.key);

  async function correr(fn: () => Promise<string | null>, avanzar = true) {
    setOcupado(true);
    setError(null);
    const e = await fn();
    setOcupado(false);
    if (e) return setError(e);
    router.refresh();
    if (avanzar) siguiente();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-8" data-asistente>
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Asistente de arranque</p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Deja lista tu barbería en {PASOS.length} pasos</h1>
        <p className="mt-2 text-muted-foreground">
          Los primeros 4 toman unos 3 minutos.{" "}
          {conexiones ? "Los datos del local, WhatsApp y el agente pueden esperar." : "Los datos del local pueden esperar."}{" "}
          Todo se puede cambiar después en Ajustes.
        </p>
      </header>

      <ol className="flex flex-wrap gap-2" aria-label="Pasos">
        {PASOS.map((p, i) => {
          const Icono = p.icono;
          return (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => {
                  setPaso(p.key);
                  setError(null);
                }}
                aria-current={paso === p.key ? "step" : undefined}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm",
                  paso === p.key ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                  hecho(p.key) && paso !== p.key && "border-success-text/40 text-success-text"
                )}
              >
                {hecho(p.key) ? <Check className="h-4 w-4" aria-hidden /> : <Icono className="h-4 w-4" aria-hidden />}
                <span>
                  {i + 1}. {p.titulo}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <section className="rounded-xl border bg-card p-4 sm:p-6">
        {paso === "negocio" && (
          <PasoNegocio estado={estado} ocupado={ocupado} correr={correr} conReservas={reservasUrl !== null} />
        )}
        {paso === "barberos" && <PasoBarberos estado={estado} ocupado={ocupado} correr={correr} siguiente={siguiente} />}
        {paso === "servicios" && <PasoServicios estado={estado} ocupado={ocupado} correr={correr} siguiente={siguiente} />}
        {paso === "horario" && <PasoHorario estado={estado} ocupado={ocupado} correr={correr} />}
        {paso === "local" && (
          <PasoLocal local={local} hayDatos={conLocal} ocupado={ocupado} correr={correr} siguiente={siguiente} />
        )}
        {paso === "conexiones" && conexiones && (
          <PasoConexiones
            conexiones={conexiones}
            ocupado={ocupado}
            correr={correr}
            enviar={enviar}
            siguiente={siguiente}
          />
        )}
        {paso === "listo" && (
          <PasoListo
            estado={estado}
            conLocal={conLocal}
            conexiones={conexiones}
            reservasUrl={reservasUrl}
            caja={caja}
            irA={setPaso}
          />
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-danger-text">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}

type PasoProps = {
  estado: EstadoArranque;
  ocupado: boolean;
  correr: (fn: () => Promise<string | null>, avanzar?: boolean) => Promise<void>;
};

function PasoNegocio({ estado, ocupado, correr, conReservas }: PasoProps & { conReservas: boolean }) {
  const [nombre, setNombre] = useState(estado.negocio.nombre);
  const [logo, setLogo] = useState<File | null>(null);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void correr(async () => {
          if (!nombre.trim()) return "Escribe el nombre de tu barbería";
          const err = await enviar("/api/settings/branding", "PUT", {
            name: nombre.trim(),
            accent: estado.negocio.color,
            currency: estado.negocio.moneda,
          });
          if (err) return err;
          if (logo) {
            const res = await fetch("/api/settings/branding/favicon", {
              method: "PUT",
              headers: { "content-type": logo.type || "application/octet-stream" },
              body: logo,
            }).catch(() => null);
            if (!res?.ok) {
              const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
              return d?.error?.message ?? "El nombre se guardó, pero el logo no. Prueba con un PNG pequeño.";
            }
          }
          return null;
        });
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">¿Cómo se llama tu barbería?</h2>
        <p className="text-sm text-muted-foreground">
          {conReservas
            ? "Sale en el menú, en la pestaña del navegador y en tu página de reservas."
            : "Sale en el menú y en la pestaña del navegador."}
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="arranque-nombre">Nombre</Label>
        <Input
          id="arranque-nombre"
          maxLength={30}
          placeholder="Barbería Don Pepe"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoFocus
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="arranque-logo">Logo (opcional)</Label>
        <label
          htmlFor="arranque-logo"
          className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-3 text-sm text-muted-foreground hover:bg-accent"
        >
          <ImageUp className="h-4 w-4" aria-hidden />
          {logo ? logo.name : estado.negocio.logo ? "Ya tienes logo. Elige otro para cambiarlo." : "Elige una imagen cuadrada (PNG o JPG)"}
        </label>
        <input
          id="arranque-logo"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon"
          className="sr-only"
          onChange={(e) => setLogo(e.target.files?.[0] ?? null)}
        />
      </div>
      <Button type="submit" disabled={ocupado}>
        {ocupado ? "Guardando…" : "Guardar y seguir"}
      </Button>
    </form>
  );
}

function PasoBarberos({ estado, ocupado, correr, siguiente }: PasoProps & { siguiente: () => void }) {
  const [nombre, setNombre] = useState("");
  const agregar = () =>
    correr(async () => {
      if (!nombre.trim()) return "Escribe el nombre del barbero";
      const err = await enviar("/api/barberos", "POST", { name: nombre.trim(), weeklyHours: null });
      if (!err) setNombre("");
      return err;
    }, false);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">¿Quién corta?</h2>
        <p className="text-sm text-muted-foreground">
          Cada barbero tiene su propia agenda: dos pueden atender a la misma hora. Si trabajas solo, agrégate tú.
        </p>
      </div>
      {estado.barberos.nombres.length > 0 && (
        <ul className="flex flex-wrap gap-2" data-arranque-barberos>
          {estado.barberos.nombres.map((n) => (
            <li key={n} className="rounded-full border bg-subtle px-3 py-1 text-sm">
              ✂️ {n}
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void agregar();
        }}
      >
        <Input
          aria-label="Nombre del barbero"
          placeholder="Nombre (ej. Toño)"
          maxLength={60}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          autoFocus
        />
        <Button type="submit" variant="outline" disabled={ocupado}>
          <Plus className="h-4 w-4" aria-hidden /> Agregar
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">Su horario propio y su descripción se ponen después en Ajustes → Barberos.</p>
      <Button onClick={siguiente} disabled={!estado.barberos.listo}>
        Seguir
      </Button>
    </div>
  );
}

function PasoServicios({ estado, ocupado, correr, siguiente }: PasoProps & { siguiente: () => void }) {
  const ya = new Set(estado.servicios.lista.map((s) => s.name.toLowerCase()));
  const [nuevo, setNuevo] = useState({ name: "", precio: 200, minutos: 30 });
  const [precios, setPrecios] = useState<Record<string, number>>(
    Object.fromEntries(SUGERIDOS.map((s) => [s.name, s.priceCents / 100]))
  );

  const agregar = (name: string, precio: number, minutos: number) =>
    correr(
      () =>
        enviar("/api/servicios", "POST", {
          name,
          priceCents: Math.round(precio * 100),
          durationMinutes: minutos,
        }),
      false
    );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">¿Qué cobras?</h2>
        <p className="text-sm text-muted-foreground">
          Ajusta el precio y toca «Agregar». El agente usa esta lista para contestar precios, y la Caja para cobrar.
        </p>
      </div>
      <ul className="divide-y rounded-md border" data-arranque-sugeridos>
        {SUGERIDOS.map((s) => {
          const agregado = ya.has(s.name.toLowerCase());
          return (
            <li key={s.name} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-36 flex-1 font-medium">{s.name}</span>
              <span className="text-muted-foreground">{s.durationMinutes} min</span>
              <span className="text-muted-foreground">$</span>
              <NumeroInput
                aria-label={`Precio de ${s.name}`}
                className="w-24"
                value={precios[s.name] ?? 0}
                onValueChange={(n) => setPrecios((p) => ({ ...p, [s.name]: n }))}
                min={0}
                max={100000}
                disabled={agregado}
              />
              {agregado ? (
                <span className="inline-flex w-24 items-center justify-center gap-1 text-success-text">
                  <Check className="h-4 w-4" aria-hidden /> Agregado
                </span>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-24"
                  disabled={ocupado}
                  onClick={() => void agregar(s.name, precios[s.name] ?? 0, s.durationMinutes)}
                >
                  Agregar
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!nuevo.name.trim()) return;
          void agregar(nuevo.name.trim(), nuevo.precio, nuevo.minutos).then(() => setNuevo({ name: "", precio: 200, minutos: 30 }));
        }}
      >
        <div className="min-w-40 flex-1 space-y-1">
          <Label htmlFor="arranque-servicio">Otro servicio</Label>
          <Input
            id="arranque-servicio"
            placeholder="Ej. Tinte, Mascarilla…"
            maxLength={60}
            value={nuevo.name}
            onChange={(e) => setNuevo((n) => ({ ...n, name: e.target.value }))}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="arranque-servicio-precio">Precio $</Label>
          <NumeroInput
            id="arranque-servicio-precio"
            className="w-24"
            value={nuevo.precio}
            onValueChange={(n) => setNuevo((x) => ({ ...x, precio: n }))}
            min={0}
            max={100000}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="arranque-servicio-min">Minutos</Label>
          <NumeroInput
            id="arranque-servicio-min"
            className="w-20"
            value={nuevo.minutos}
            onValueChange={(n) => setNuevo((x) => ({ ...x, minutos: n }))}
            min={5}
            max={480}
            entero
          />
        </div>
        <Button type="submit" variant="outline" disabled={ocupado || !nuevo.name.trim()}>
          <Plus className="h-4 w-4" aria-hidden /> Agregar
        </Button>
      </form>
      {estado.servicios.lista.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Tienes {estado.servicios.lista.length}:{" "}
          {estado.servicios.lista.map((s) => `${s.name} ${pesos(s.priceCents)}`).join(" · ")}
        </p>
      )}
      <Button onClick={siguiente} disabled={!estado.servicios.listo}>
        Seguir
      </Button>
    </div>
  );
}

function PasoHorario({ estado, ocupado, correr }: PasoProps) {
  const actual: WeeklyHours = estado.horario.weeklyHours;
  const primerIntervalo = DIAS.map((d) => actual[d.key]?.[0]).find(Boolean);
  const [dias, setDias] = useState<Set<WeekdayKey>>(
    () =>
      new Set(
        estado.horario.listo
          ? DIAS.filter((d) => (actual[d.key]?.length ?? 0) > 0).map((d) => d.key)
          : (["tue", "wed", "thu", "fri", "sat"] as WeekdayKey[])
      )
  );
  const [abre, setAbre] = useState(estado.horario.listo && primerIntervalo ? primerIntervalo.start : "10:00");
  const [cierra, setCierra] = useState(estado.horario.listo && primerIntervalo ? primerIntervalo.end : "20:00");
  const [turno, setTurno] = useState(estado.horario.listo ? estado.horario.slotMinutes : 30);

  const alternar = (d: WeekdayKey) =>
    setDias((s) => {
      const n = new Set(s);
      if (n.has(d)) n.delete(d);
      else n.add(d);
      return n;
    });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void correr(async () => {
          if (dias.size === 0) return "Elige al menos un día";
          if (abre >= cierra) return "La hora de cierre va después de la de apertura";
          const weeklyHours = Object.fromEntries(
            DIAS.filter((d) => dias.has(d.key)).map((d) => [d.key, [{ start: abre, end: cierra }]])
          );
          return enviar("/api/calendar/settings", "PUT", {
            weeklyHours,
            slotMinutes: turno,
            bufferMinutes: 0,
            minNoticeHours: 1,
            maxDaysAhead: 14,
          });
        });
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">¿Cuándo abres?</h2>
        <p className="text-sm text-muted-foreground">
          Es el horario de la barbería. Si un barbero entra más tarde, se le pone su horario en Ajustes → Barberos.
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Días que abre">
        {DIAS.map((d) => (
          <button
            key={d.key}
            type="button"
            aria-pressed={dias.has(d.key)}
            onClick={() => alternar(d.key)}
            className={cn(
              "w-14 rounded-md border py-2 text-sm",
              dias.has(d.key) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent"
            )}
          >
            {d.corto}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="arranque-abre">Abre</Label>
          <Input id="arranque-abre" type="time" value={abre} onChange={(e) => setAbre(e.target.value)} className="w-32" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="arranque-cierra">Cierra</Label>
          <Input id="arranque-cierra" type="time" value={cierra} onChange={(e) => setCierra(e.target.value)} className="w-32" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="arranque-turno">Cada cita dura</Label>
          <select
            id="arranque-turno"
            value={turno}
            onChange={(e) => setTurno(Number(e.target.value))}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            {[20, 30, 40, 45, 60].map((m) => (
              <option key={m} value={m}>
                {m} minutos
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        ¿Cierras a mediodía o cada día es distinto? Guárdalo así y ajústalo después en Ajustes → Horario.
      </p>
      <Button type="submit" disabled={ocupado}>
        {ocupado ? "Guardando…" : "Guardar horario"}
      </Button>
    </form>
  );
}

function PasoLocal({
  local,
  hayDatos,
  ocupado,
  correr,
  siguiente,
}: Omit<PasoProps, "estado"> & { local: DatosLocal; hayDatos: boolean; siguiente: () => void }) {
  const [datos, setDatos] = useState(local);

  return (
    <form
      className="space-y-4"
      data-arranque-local
      onSubmit={(e) => {
        e.preventDefault();
        void correr(async () => problemaDeLocal(datos) ?? enviar("/api/settings/local", "PUT", datos));
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">¿Qué te preguntan siempre?</h2>
        <p className="text-sm text-muted-foreground">
          Tu agente contesta con estos datos. Todo es opcional: llena solo lo que quieras que diga. Los precios y el
          horario ya los toma de los pasos anteriores.
        </p>
      </div>
      <CamposLocal datos={datos} onChange={setDatos} disabled={ocupado} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={ocupado}>
          {ocupado ? "Guardando…" : "Guardar y seguir"}
        </Button>
        <Button type="button" variant="outline" disabled={ocupado} onClick={siguiente}>
          {hayDatos ? "Seguir sin cambios" : "Hacerlo después"}
        </Button>
      </div>
    </form>
  );
}

function PasoListo({
  estado,
  conLocal,
  conexiones,
  reservasUrl,
  caja,
  irA,
}: {
  estado: EstadoArranque;
  conLocal: boolean;
  conexiones: EstadoConexiones | null;
  reservasUrl: string | null;
  caja: boolean;
  irA: (p: PasoKey) => void;
}) {
  const faltan = TODOS.filter((p) => esBase(p.key) && !estado[p.key].listo);
  const sinConectar = conexiones?.pasos.filter((p) => !p.listo) ?? [];
  if (faltan.length) {
    return (
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">Casi</h2>
        <p className="text-sm text-muted-foreground">Te falta:</p>
        <ul className="space-y-2">
          {faltan.map((p) => (
            <li key={p.key}>
              <button type="button" onClick={() => irA(p.key)} className="inline-flex items-center gap-1.5 text-brand-text underline underline-offset-2">
                <X className="h-4 w-4" aria-hidden /> {p.titulo}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="space-y-4" data-arranque-listo>
      <h2 className="text-lg font-semibold">¡{estado.negocio.nombre} está lista! 💈</h2>
      <p className="text-sm text-muted-foreground">Desde hoy ya puedes:</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        <li>
          <Link href="/bookings" className="block rounded-lg border p-3 hover:bg-accent">
            <span className="font-medium">Agendar citas</span>
            <span className="block text-xs text-muted-foreground">Citas → «Nueva cita», con barbero y servicio.</span>
          </Link>
        </li>
        {caja && (
          <li>
            <Link href="/caja" className="block rounded-lg border p-3 hover:bg-accent">
              <span className="font-medium">Cobrar y ver comisiones</span>
              <span className="block text-xs text-muted-foreground">Caja: lo del día y lo de cada barbero.</span>
            </Link>
          </li>
        )}
        {reservasUrl && (
          <li className="sm:col-span-2">
            <div className="rounded-lg border p-3">
              <span className="font-medium">Tu link de reservas</span>
              <span className="block text-xs text-muted-foreground">
                Ponlo en tu Instagram, Facebook y Google: tus clientes apartan solos.
              </span>
              <a href={reservasUrl} target="_blank" rel="noreferrer" className="mt-1 block break-all text-sm text-brand-text underline">
                {reservasUrl}
              </a>
            </div>
          </li>
        )}
      </ul>
      {!conLocal && (
        <div className="rounded-lg border bg-subtle p-3 text-sm" data-arranque-sin-local>
          <p>Tu agente todavía no sabe tu dirección, cómo se paga ni tus reglas.</p>
          <button
            type="button"
            onClick={() => irA("local")}
            className="mt-1 text-brand-text underline underline-offset-2"
          >
            Agregar los datos del local
          </button>
        </div>
      )}
      {conexiones && !conexiones.completo && (
        <div className="rounded-lg border bg-subtle p-3 text-sm" data-arranque-pendiente>
          <p>
            <span className="font-medium">Para que tu agente agende solo por WhatsApp falta:</span>{" "}
            {sinConectar.length ? sinConectar.map((p) => p.titulo).join(", ") : "encenderlo"}.
          </p>
          <button
            type="button"
            onClick={() => irA("conexiones")}
            className="mt-1 text-brand-text underline underline-offset-2"
          >
            Ver cómo se hace
          </button>
        </div>
      )}
    </div>
  );
}
