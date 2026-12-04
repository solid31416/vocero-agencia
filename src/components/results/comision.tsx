"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Download } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { NumeroInput } from "@/components/ui/numero-input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Section } from "@/components/results/section";
import {
  ESTADO_CITA,
  MAX_PESOS_POR_CITA,
  moverMes,
  nombreMes,
  pesos,
  type ReporteComision,
} from "@/lib/comision";

/**
 * Barbería (2026-12-03) — Resultados → Comisión por agendar.
 * Cuántas citas apartó Peter en el mes y cuánto se cobra por ellas.
 * El power user la ve siempre, cambia el monto y decide si el dueño de la
 * barbería la ve (2026-12-04). El dueño, si se la encendieron, la ve y baja el
 * PDF, pero no cambia nada.
 */

type Dto = ReporteComision & { puedeEditar: boolean };

function fecha(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: tz,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function Comision({ mesInicial }: { mesInicial: string }) {
  const [mes, setMes] = useState(mesInicial);
  const [d, setD] = useState<Dto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [monto, setMonto] = useState(0);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [cambiandoVisible, setCambiandoVisible] = useState(false);
  const [avisoVisible, setAvisoVisible] = useState<string | null>(null);

  const cargar = useCallback(async (m: string) => {
    const res = await fetch(`/api/comision?mes=${m}`).catch(() => null);
    if (!res?.ok) return setError("No se pudo calcular. Intenta de nuevo en un momento.");
    const dto = (await res.json()) as Dto;
    setD(dto);
    setMonto(dto.pesosPorCitaCents / 100);
    setError(null);
  }, []);

  useEffect(() => {
    void cargar(mes);
  }, [cargar, mes]);

  async function guardar() {
    setGuardando(true);
    setAviso(null);
    const res = await fetch("/api/comision", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pesosPorCita: monto }),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) {
      const e = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return setAviso({ ok: false, texto: e?.error?.message ?? "No se pudo guardar" });
    }
    setAviso({ ok: true, texto: "Guardado" });
    void cargar(mes);
  }

  async function cambiarVisible(visibleAdmin: boolean) {
    if (!d) return;
    setCambiandoVisible(true);
    setAvisoVisible(null);
    setD({ ...d, visibleAdmin });
    const res = await fetch("/api/comision", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visibleAdmin }),
    }).catch(() => null);
    setCambiandoVisible(false);
    if (!res?.ok) {
      setD({ ...d, visibleAdmin: !visibleAdmin });
      setAvisoVisible("No se pudo guardar. Intenta de nuevo.");
    }
  }

  const cargando = !d && !error;
  const esteMes = mes === mesInicial;
  const cambioSinGuardar = d ? Math.round(monto * 100) !== d.pesosPorCitaCents : false;

  return (
    <div className="flex h-full flex-col" data-comision>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <Link href="/results" className="mb-1 inline-flex items-center gap-1 text-xs text-text-3 hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Resultados
          </Link>
          <h2 className="text-[17px] font-bold tracking-tight">Comisión por agendar</h2>
          <p className="text-xs text-text-3">Las citas que Peter apartó por WhatsApp y cuánto se paga por ellas.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-md border">
            <Button variant="ghost" size="sm" aria-label="Mes anterior" onClick={() => { setD(null); setMes(moverMes(mes, -1)); }}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="min-w-[9.5rem] text-center text-sm font-medium capitalize" data-comision-mes>
              {nombreMes(mes)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Mes siguiente"
              disabled={esteMes}
              onClick={() => { setD(null); setMes(moverMes(mes, 1)); }}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
          <a href={`/api/comision/pdf?mes=${mes}`} download className={buttonVariants({ size: "sm" })} data-comision-pdf>
            <Download className="mr-1.5 h-4 w-4" /> Descargar PDF
          </a>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3 sm:p-6">
        {d?.puedeEditar && (
          <div
            className="flex flex-wrap items-center gap-3 rounded-lg border bg-subtle px-4 py-3"
            data-comision-visible={d.visibleAdmin}
          >
            <Switch
              checked={d.visibleAdmin}
              onCheckedChange={(v) => void cambiarVisible(v)}
              disabled={cambiandoVisible}
              label="El dueño de la barbería ve la comisión"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {d.visibleAdmin ? "El dueño de la barbería la ve" : "Solo tú la ves"}
              </p>
              <p className="text-xs text-text-3">
                {d.visibleAdmin
                  ? "Le sale el botón «Comisión por agendar» en Resultados y puede bajar el PDF. No puede cambiar el monto."
                  : "Enciéndelo para que el dueño vea esta pantalla y baje el PDF. El monto solo lo cambias tú."}
              </p>
            </div>
            {avisoVisible && <span className="text-xs text-danger-text">{avisoVisible}</span>}
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <Section
              title={esteMes ? "Este mes" : nombreMes(mes)}
              hint="Cuenta cada cita que apartó Peter, por el día en que la apartó. Asistió o no, cuenta igual."
              loading={cargando}
              error={error}
              hasData={!!d}
            >
              {d && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <p className="text-xs text-text-3">Citas agendadas</p>
                      <p className="text-3xl font-bold tabular-nums" data-comision-citas>{d.citas.length}</p>
                    </div>
                    <div>
                      <p className="text-xs text-text-3">Por cita</p>
                      <p className="text-3xl font-bold tabular-nums">{pesos(d.pesosPorCitaCents)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-text-3">Total a pagar</p>
                      <p className="text-3xl font-bold tabular-nums text-primary" data-comision-total>{pesos(d.totalCents)}</p>
                    </div>
                  </div>
                  <p className="text-sm text-text-2">
                    {d.citas.length} {d.citas.length === 1 ? "cita" : "citas"} × {pesos(d.pesosPorCitaCents)} ={" "}
                    <b>{pesos(d.totalCents)}</b>
                    {d.canceladas > 0 && (
                      <span className="text-text-3">
                        {" "}· {d.canceladas} {d.canceladas === 1 ? "cancelada no cuenta" : "canceladas no cuentan"}
                      </span>
                    )}
                  </p>
                  <p className="rounded-md bg-subtle px-3 py-2 text-xs text-text-2">
                    No cuentan las citas que el equipo agenda a mano, ni las del Laboratorio. Una cita que se cancela
                    sale de la cuenta.
                  </p>
                </div>
              )}
            </Section>
          </div>

          <div className="lg:col-span-5">
            <Section
              title="Monto por cita"
              hint={d?.puedeEditar ? "Lo que se cobra por cada cita agendada." : "Lo acordado con tu proveedor."}
              loading={cargando}
              error={error}
              hasData={!!d}
            >
              {d && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="comision-monto">Pesos por cita agendada</Label>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-text-3">$</span>
                      <NumeroInput
                        id="comision-monto"
                        className="w-32"
                        value={monto}
                        onValueChange={setMonto}
                        min={0}
                        max={MAX_PESOS_POR_CITA}
                        disabled={!d.puedeEditar}
                        readOnly={!d.puedeEditar}
                        data-comision-monto
                      />
                      <span className="text-sm text-text-3">MXN</span>
                    </div>
                  </div>
                  {d.puedeEditar ? (
                    <div className="flex items-center gap-3">
                      <Button size="sm" onClick={guardar} disabled={guardando || !cambioSinGuardar} data-comision-guardar>
                        {guardando ? "Guardando…" : "Guardar"}
                      </Button>
                      {aviso && (
                        <span className={aviso.ok ? "text-xs text-success-text" : "text-xs text-danger-text"}>{aviso.texto}</span>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-text-3">Solo quien te da soporte puede cambiar este monto.</p>
                  )}
                </div>
              )}
            </Section>
          </div>
        </div>

        <Section
          title="Citas que cuentan"
          loading={cargando}
          error={error}
          hasData={!!d}
          empty={!!d && d.citas.length === 0}
          emptyText="Peter no apartó citas en este mes."
        >
          {d && d.citas.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-comision-tabla>
                <thead>
                  <tr className="text-left text-xs text-text-3">
                    <th className="pb-1 pr-3 font-medium">#</th>
                    <th className="pb-1 pr-3 font-medium">Apartada</th>
                    <th className="pb-1 pr-3 font-medium">Cliente</th>
                    <th className="pb-1 pr-3 font-medium">Barbero</th>
                    <th className="pb-1 pr-3 font-medium">Servicio</th>
                    <th className="pb-1 pr-3 font-medium">Cita</th>
                    <th className="pb-1 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {d.citas.map((c, i) => (
                    <tr key={c.id} className="border-t">
                      <td className="py-1.5 pr-3 tabular-nums text-text-3">{i + 1}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fecha(c.apartadaEn, d.timezone)}</td>
                      <td className="py-1.5 pr-3">{c.cliente}</td>
                      <td className="py-1.5 pr-3">{c.barbero ?? "—"}</td>
                      <td className="py-1.5 pr-3">{c.servicio ?? "—"}</td>
                      <td className="py-1.5 pr-3 whitespace-nowrap">{fecha(c.citaEn, d.timezone)}</td>
                      <td className="py-1.5">{ESTADO_CITA[c.estado]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>
    </div>
  );
}
