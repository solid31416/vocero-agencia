"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Trash2, Wallet } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumeroInput } from "@/components/ui/numero-input";
import { Switch } from "@/components/ui/switch";
import { addDaysISO } from "@/lib/time/slots";
import {
  METODOS,
  METODO_TEXTO,
  lunesDe,
  pesos,
  type CobroDto,
  type ConfigCaja,
  type Metodo,
  type PorCobrarDto,
  type ResumenCaja,
} from "@/lib/caja";

/**
 * Barbería — la Caja. Lo que falta por cobrar de las citas, cobrar con un
 * toque (monto, propina, cómo pagó), ventas sueltas, y el corte del día o la
 * semana por barbero con su comisión.
 */

type Barbero = { id: string; name: string };
type Servicio = { id: string; name: string; priceCents: number };
type Datos = {
  periodo: { from: string; to: string; hoy: string; timezone: string };
  config: ConfigCaja;
  cobros: CobroDto[];
  porCobrar: PorCobrarDto[];
  resumen: ResumenCaja;
  barberos: Barbero[];
  servicios: Servicio[];
  puedeEditar: boolean;
};

type Modo = "dia" | "semana";

function rango(modo: Modo, fecha: string): { from: string; to: string } {
  if (modo === "dia") return { from: fecha, to: fecha };
  const lunes = lunesDe(fecha);
  return { from: lunes, to: addDaysISO(lunes, 6) };
}

function fechaLarga(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${iso}T12:00:00Z`));
}

function fechaCorta(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${iso}T12:00:00Z`)
  );
}

export function CajaClient({ hoy, timezone }: { hoy: string; timezone: string }) {
  const [modo, setModo] = useState<Modo>("dia");
  const [fecha, setFecha] = useState(hoy);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cobrando, setCobrando] = useState<string | null>(null); // bookingId o "suelta"

  const { from, to } = rango(modo, fecha);

  const cargar = useCallback(async () => {
    const res = await fetch(`/api/caja?from=${from}&to=${to}`).catch(() => null);
    if (!res?.ok) return setError("No se pudo cargar la caja");
    setError(null);
    setDatos((await res.json()) as Datos);
  }, [from, to]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const hora = (iso: string) =>
    new Intl.DateTimeFormat("es-MX", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(new Date(iso));
  const diaYHora = (iso: string) =>
    new Intl.DateTimeFormat("es-MX", {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    }).format(new Date(iso));
  const cuando = modo === "dia" ? hora : diaYHora;

  function mover(dias: number) {
    setFecha((f) => addDaysISO(f, modo === "dia" ? dias : dias * 7));
    setCobrando(null);
  }

  async function borrar(id: string) {
    if (!window.confirm("¿Borrar este cobro? La cita vuelve a «por cobrar».")) return;
    const res = await fetch(`/api/caja/cobros/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) return setError("No se pudo borrar el cobro");
    void cargar();
  }

  const titulo =
    modo === "dia"
      ? fecha === hoy
        ? `Hoy, ${fechaLarga(fecha)}`
        : fechaLarga(fecha)
      : `Semana del ${fechaCorta(from)} al ${fechaCorta(to)}`;

  return (
    <div className="flex h-full flex-col" data-caja>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <h2 className="text-[17px] font-bold tracking-tight">Caja</h2>
          <p className="text-xs text-text-3">Lo cobrado, lo que falta y la comisión de cada barbero.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Periodo">
            {(["dia", "semana"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={modo === m}
                onClick={() => {
                  setModo(m);
                  setCobrando(null);
                }}
                className={cn(
                  "rounded px-3 py-1 text-sm",
                  modo === m ? "bg-primary text-primary-foreground" : "text-text-2 hover:bg-accent"
                )}
              >
                {m === "dia" ? "Día" : "Semana"}
              </button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => mover(-1)} aria-label="Anterior">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="sm" onClick={() => mover(1)} aria-label="Siguiente">
            <ChevronRight className="h-4 w-4" />
          </Button>
          {fecha !== hoy && (
            <Button variant="outline" size="sm" onClick={() => setFecha(hoy)}>
              Hoy
            </Button>
          )}
          <Button size="sm" onClick={() => setCobrando("suelta")}>
            <Plus className="h-4 w-4" aria-hidden /> Venta suelta
          </Button>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-6">
        <p className="text-sm font-medium first-letter:uppercase" data-caja-titulo>
          {titulo}
        </p>
        {error && (
          <p role="alert" className="text-sm text-danger-text">
            {error}
          </p>
        )}
        {!datos ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : (
          <>
            {cobrando === "suelta" && (
              <Card>
                <CardHeader>
                  <CardTitle>Venta suelta</CardTitle>
                  <CardDescription>Un corte sin cita, un producto, lo que sea que se cobre.</CardDescription>
                </CardHeader>
                <CardContent>
                  <CobroForm
                    inicial={{ bookingId: null, barberoId: null, servicioId: null, montoCents: 0 }}
                    barberos={datos.barberos}
                    servicios={datos.servicios}
                    conConcepto
                    onCancelar={() => setCobrando(null)}
                    onListo={() => {
                      setCobrando(null);
                      void cargar();
                    }}
                  />
                </CardContent>
              </Card>
            )}

            <Totales resumen={datos.resumen} />

            <Card data-caja-barberos>
              <CardHeader>
                <CardTitle>Por barbero</CardTitle>
                <CardDescription>
                  Su comisión es su porcentaje de lo vendido
                  {datos.config.propinaAlBarbero ? ", más sus propinas" : ""}.
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1.5 font-medium">Barbero</th>
                      <th className="py-1.5 text-right font-medium">Cobros</th>
                      <th className="py-1.5 text-right font-medium">Ventas</th>
                      <th className="py-1.5 text-right font-medium">Propinas</th>
                      <th className="py-1.5 text-right font-medium">%</th>
                      <th className="py-1.5 text-right font-medium">A pagarle</th>
                      <th className="py-1.5 text-right font-medium">Negocio</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {datos.resumen.barberos.map((f) => (
                      <tr key={f.barberoId ?? "sin"} data-barbero={f.nombre}>
                        <td className="py-2 font-medium">{f.nombre}</td>
                        <td className="py-2 text-right tabular-nums">{f.cobros}</td>
                        <td className="py-2 text-right tabular-nums">{pesos(f.ventasCents)}</td>
                        <td className="py-2 text-right tabular-nums">{pesos(f.propinasCents)}</td>
                        <td className="py-2 text-right tabular-nums">{f.barberoId ? `${f.porcentaje}%` : "—"}</td>
                        <td className="py-2 text-right font-semibold tabular-nums" data-pagar>
                          {pesos(f.pagarCents)}
                        </td>
                        <td className="py-2 text-right tabular-nums">{pesos(f.negocioCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t-2 font-semibold">
                    <tr>
                      <td className="py-2">Total</td>
                      <td className="py-2 text-right tabular-nums">{datos.resumen.cobros}</td>
                      <td className="py-2 text-right tabular-nums">{pesos(datos.resumen.ventasCents)}</td>
                      <td className="py-2 text-right tabular-nums">{pesos(datos.resumen.propinasCents)}</td>
                      <td />
                      <td className="py-2 text-right tabular-nums">{pesos(datos.resumen.pagarCents)}</td>
                      <td className="py-2 text-right tabular-nums">{pesos(datos.resumen.negocioCents)}</td>
                    </tr>
                  </tfoot>
                </table>
              </CardContent>
            </Card>

            <Card data-caja-pendientes>
              <CardHeader>
                <CardTitle>Por cobrar ({datos.porCobrar.length})</CardTitle>
                <CardDescription>Las citas del periodo que todavía no se cobran.</CardDescription>
              </CardHeader>
              <CardContent>
                {datos.porCobrar.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nada pendiente.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {datos.porCobrar.map((p) => (
                      <li key={p.bookingId} className="py-2" data-pendiente={p.contacto ?? ""}>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="w-24 tabular-nums text-muted-foreground">{cuando(p.scheduledAt)}</span>
                          <span className="font-medium">{p.contacto || "Cliente"}</span>
                          <span className="text-muted-foreground">
                            {[p.servicio, p.barbero && `con ${p.barbero}`].filter(Boolean).join(" ")}
                          </span>
                          {p.precioCents ? <span className="tabular-nums">{pesos(p.precioCents)}</span> : null}
                          {cobrando !== p.bookingId && (
                            <Button size="sm" variant="outline" className="ml-auto" onClick={() => setCobrando(p.bookingId)}>
                              <Wallet className="h-4 w-4" aria-hidden /> Cobrar
                            </Button>
                          )}
                        </div>
                        {cobrando === p.bookingId && (
                          <div className="mt-3 rounded-md border bg-subtle p-3">
                            <CobroForm
                              inicial={{
                                bookingId: p.bookingId,
                                barberoId: p.barberoId,
                                servicioId: p.servicioId,
                                montoCents: p.precioCents ?? 0,
                              }}
                              barberos={datos.barberos}
                              servicios={datos.servicios}
                              onCancelar={() => setCobrando(null)}
                              onListo={() => {
                                setCobrando(null);
                                void cargar();
                              }}
                            />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card data-caja-cobros>
              <CardHeader>
                <CardTitle>Cobros ({datos.cobros.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {datos.cobros.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Todavía no se cobra nada.</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {datos.cobros.map((c) => (
                      <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-cobro={c.concepto}>
                        <span className="w-24 tabular-nums text-muted-foreground">{cuando(c.cobradoEn)}</span>
                        <span className="font-medium">{c.concepto}</span>
                        <span className="text-muted-foreground">
                          {[c.contacto, c.barbero && `con ${c.barbero}`].filter(Boolean).join(" · ")}
                        </span>
                        <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px]">{METODO_TEXTO[c.metodo]}</span>
                        <span className="ml-auto tabular-nums">
                          {pesos(c.montoCents)}
                          {c.propinaCents > 0 && (
                            <span className="text-muted-foreground"> + {pesos(c.propinaCents)} propina</span>
                          )}
                        </span>
                        {datos.puedeEditar && (
                          <button
                            type="button"
                            onClick={() => void borrar(c.id)}
                            aria-label={`Borrar cobro ${c.concepto}`}
                            className="rounded p-1 text-text-3 hover:bg-accent hover:text-danger-text"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            {datos.puedeEditar && (
              <Comisiones config={datos.config} barberos={datos.barberos} onGuardado={() => void cargar()} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Totales({ resumen }: { resumen: ResumenCaja }) {
  const tiles: { label: string; valor: number; fuerte?: boolean }[] = [
    { label: "Cobrado", valor: resumen.totalCents, fuerte: true },
    { label: "Propinas", valor: resumen.propinasCents },
    ...METODOS.map((m) => ({ label: METODO_TEXTO[m], valor: resumen.porMetodo[m] })),
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5" data-caja-totales>
      {tiles.map((t) => (
        <div key={t.label} className="rounded-lg border bg-card p-3" data-total={t.label}>
          <p className="text-xs text-muted-foreground">{t.label}</p>
          <p className={cn("tabular-nums", t.fuerte ? "text-xl font-bold" : "text-lg font-semibold")}>{pesos(t.valor)}</p>
        </div>
      ))}
    </div>
  );
}

function CobroForm({
  inicial,
  barberos,
  servicios,
  conConcepto = false,
  onCancelar,
  onListo,
}: {
  inicial: { bookingId: string | null; barberoId: string | null; servicioId: string | null; montoCents: number };
  barberos: Barbero[];
  servicios: Servicio[];
  conConcepto?: boolean;
  onCancelar: () => void;
  onListo: () => void;
}) {
  const [barberoId, setBarberoId] = useState(inicial.barberoId ?? "");
  const [servicioId, setServicioId] = useState(inicial.servicioId ?? "");
  const [concepto, setConcepto] = useState("");
  const [monto, setMonto] = useState(inicial.montoCents / 100);
  const [propina, setPropina] = useState(0);
  const [metodo, setMetodo] = useState<Metodo>("efectivo");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function elegirServicio(id: string) {
    setServicioId(id);
    const s = servicios.find((x) => x.id === id);
    if (s) setMonto(s.priceCents / 100);
  }

  async function cobrar() {
    setEnviando(true);
    setError(null);
    const res = await fetch("/api/caja/cobros", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        bookingId: inicial.bookingId,
        barberoId: barberoId || null,
        servicioId: servicioId || null,
        concepto: concepto.trim(),
        montoCents: Math.round(monto * 100),
        propinaCents: Math.round(propina * 100),
        metodo,
      }),
    }).catch(() => null);
    setEnviando(false);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return setError(d?.error?.message ?? "No se pudo cobrar");
    }
    onListo();
  }

  const selectCls = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
  return (
    <div className="space-y-3" data-cobro-form>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="cobro-barbero">Barbero</Label>
          <select id="cobro-barbero" className={selectCls} value={barberoId} onChange={(e) => setBarberoId(e.target.value)}>
            <option value="">Sin barbero</option>
            {barberos.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="cobro-servicio">Servicio</Label>
          <select id="cobro-servicio" className={selectCls} value={servicioId} onChange={(e) => elegirServicio(e.target.value)}>
            <option value="">—</option>
            {servicios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({pesos(s.priceCents)})
              </option>
            ))}
          </select>
        </div>
        {conConcepto && (
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="cobro-concepto">Concepto (opcional)</Label>
            <Input
              id="cobro-concepto"
              maxLength={120}
              placeholder="Cera, corte sin cita…"
              value={concepto}
              onChange={(e) => setConcepto(e.target.value)}
            />
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="cobro-monto">Monto ($)</Label>
          <NumeroInput id="cobro-monto" value={monto} onValueChange={setMonto} min={0} max={100000} vacio={0} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="cobro-propina">Propina ($)</Label>
          <NumeroInput id="cobro-propina" value={propina} onValueChange={setPropina} min={0} max={100000} vacio={0} />
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Cómo pagó">
        {METODOS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={metodo === m}
            onClick={() => setMetodo(m)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              metodo === m ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent"
            )}
          >
            {METODO_TEXTO[m]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void cobrar()} disabled={enviando}>
          {enviando ? "Cobrando…" : `Cobrar ${pesos(Math.round((monto + propina) * 100))}`}
        </Button>
        <Button variant="outline" onClick={onCancelar} disabled={enviando}>
          Cancelar
        </Button>
        {error && (
          <span role="alert" className="text-sm text-danger-text">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}

function Comisiones({
  config: inicial,
  barberos,
  onGuardado,
}: {
  config: ConfigCaja;
  barberos: Barbero[];
  onGuardado: () => void;
}) {
  const [config, setConfig] = useState(inicial);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => setConfig(inicial), [inicial]);

  function porcentaje(id: string, n: number) {
    setConfig((c) => ({ ...c, comisiones: { ...c.comisiones, [id]: n } }));
    setAviso(null);
  }

  async function guardar() {
    setGuardando(true);
    const res = await fetch("/api/caja/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(config),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) return setAviso({ ok: false, texto: "No se pudo guardar" });
    setAviso({ ok: true, texto: "Guardado" });
    onGuardado();
  }

  return (
    <Card className="max-w-2xl" data-caja-comisiones>
      <CardHeader>
        <CardTitle>Comisiones</CardTitle>
        <CardDescription>Qué porcentaje de lo que vende se lleva cada barbero.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="comision-general">General</Label>
          <NumeroInput
            id="comision-general"
            className="w-20"
            value={config.comisionPorDefecto}
            onValueChange={(n) => setConfig((c) => ({ ...c, comisionPorDefecto: n }))}
            min={0}
            max={100}
            entero
          />
          <span className="text-sm text-muted-foreground">% para quien no tenga uno propio</span>
        </div>
        {barberos.length > 0 && (
          <ul className="space-y-2">
            {barberos.map((b) => (
              <li key={b.id} className="flex items-center gap-2">
                <span className="w-40 truncate text-sm">{b.name}</span>
                <NumeroInput
                  aria-label={`Comisión de ${b.name}`}
                  className="w-20"
                  value={config.comisiones[b.id] ?? config.comisionPorDefecto}
                  onValueChange={(n) => porcentaje(b.id, n)}
                  min={0}
                  max={100}
                  entero
                />
                <span className="text-sm text-muted-foreground">%</span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-start justify-between gap-3">
          <div>
            <Label>Las propinas son del barbero</Label>
            <p className="text-xs text-muted-foreground">Apagado, entran a la caja del negocio.</p>
          </div>
          <Switch
            checked={config.propinaAlBarbero}
            onCheckedChange={(v) => setConfig((c) => ({ ...c, propinaAlBarbero: v }))}
            label="Las propinas son del barbero"
          />
        </div>
        <div className="flex items-center gap-3">
          <Button onClick={() => void guardar()} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar comisiones"}
          </Button>
          {aviso && (
            <span role="status" className={cn("text-sm", aviso.ok ? "text-success-text" : "text-danger-text")}>
              {aviso.texto}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
