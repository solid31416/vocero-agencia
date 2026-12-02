"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, MessageCircle, Star } from "lucide-react";
import { cn, formatPhone } from "@/lib/utils";
import { pesos } from "@/lib/pesos";
import { haceTexto, ritmoTexto, type FiltroFrecuentes, type FrecuenteDto } from "@/lib/frecuentes";
import { EstadoBadge } from "./ficha-visitas";

/**
 * Barbería — Clientes frecuentes: quién viene seguido, cuánto deja y a quién
 * ya le toca volver. La vista que el dueño abre para saber a quién escribirle.
 */

type Totales = { clientes: number; frecuentes: number; pronto: number; leToca: number; perdidos: number; nuevos: number };

const FILTROS: { valor: FiltroFrecuentes; texto: string; total: (t: Totales) => number; ayuda: string }[] = [
  { valor: "le_toca", texto: "Ya les toca", total: (t) => t.leToca, ayuda: "Pasó su tiempo de siempre y no tienen cita." },
  { valor: "pronto", texto: "Les toca esta semana", total: (t) => t.pronto, ayuda: "Su siguiente corte cae en estos 7 días y no tienen cita." },
  { valor: "perdido", texto: "Se están perdiendo", total: (t) => t.perdidos, ayuda: "Llevan el doble de su tiempo sin venir." },
  { valor: "frecuentes", texto: "Frecuentes", total: (t) => t.frecuentes, ayuda: "4 visitas o más en el último año." },
  { valor: "nuevo", texto: "Nuevos", total: (t) => t.nuevos, ayuda: "Vinieron una vez y aún están en su tiempo." },
  { valor: "todos", texto: "Todos", total: (t) => t.clientes, ayuda: "Todos los que han venido en 2 años." },
];

export function FrecuentesClient() {
  const [filtro, setFiltro] = useState<FiltroFrecuentes>("le_toca");
  const [datos, setDatos] = useState<{ totales: Totales; clientes: FrecuenteDto[] } | null>(null);

  useEffect(() => {
    let vivo = true;
    setDatos((d) => (d ? { ...d, clientes: [] } : d));
    fetch(`/api/frecuentes?filtro=${filtro}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => vivo && d && setDatos(d))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [filtro]);

  const ayuda = FILTROS.find((f) => f.valor === filtro)?.ayuda;
  return (
    <div className="flex h-full flex-col" data-frecuentes>
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3 sm:px-6 sm:py-4">
        <Link href="/contacts" className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground" aria-label="Volver a Contactos">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h2 className="text-[17px] font-bold tracking-tight">Clientes frecuentes</h2>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FILTROS.map((f) => (
            <button
              key={f.valor}
              type="button"
              aria-pressed={filtro === f.valor}
              onClick={() => setFiltro(f.valor)}
              className={cn(
                "rounded-xl border p-3 text-left transition-colors",
                filtro === f.valor ? "border-primary bg-brand-tint" : "bg-card hover:bg-accent"
              )}
              data-filtro={f.valor}
            >
              <span className="block text-2xl font-bold tabular-nums">{datos ? f.total(datos.totales) : "—"}</span>
              <span className="block text-xs text-text-2">{f.texto}</span>
            </button>
          ))}
        </div>
        {ayuda && <p className="text-sm text-muted-foreground">{ayuda}</p>}

        {!datos ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : datos.clientes.length === 0 ? (
          <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
            {datos.totales.clientes === 0
              ? "Aquí aparecen tus clientes cuando sus citas se marcan como realizadas."
              : "Nadie en esta lista por ahora. 👌"}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b text-left text-xs text-text-3">
                <tr>
                  <th className="px-4 py-2 font-medium">Cliente</th>
                  <th className="px-3 py-2 font-medium">Visitas</th>
                  <th className="px-3 py-2 font-medium">Última vez</th>
                  <th className="px-3 py-2 font-medium">Viene</th>
                  <th className="px-3 py-2 font-medium">Se corta con</th>
                  <th className="px-3 py-2 text-right font-medium">Ha dejado*</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {datos.clientes.map((c) => (
                  <tr key={c.contactId} className="border-b last:border-0" data-cliente={c.nombre}>
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-1.5 font-medium">
                        {c.nombre}
                        {c.frecuente && <Star className="h-3.5 w-3.5 fill-current text-warning-text" aria-label="Frecuente" />}
                      </span>
                      <span className="text-xs text-text-3">{formatPhone(c.telefono)}</span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">{c.visitas}</td>
                    <td className="px-3 py-2.5">{haceTexto(c.diasDesdeUltima)}</td>
                    <td className="px-3 py-2.5">{c.cadaDias === null ? "1ª visita" : ritmoTexto(c.cadaDias)}</td>
                    <td className="px-3 py-2.5">{c.barberoFavorito ?? "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {c.gastoCents === null ? "—" : pesos(c.gastoCents)}
                    </td>
                    <td className="px-3 py-2.5">
                      <EstadoBadge estado={c.estado} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <Link
                        href={`/inbox?contact=${c.contactId}`}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-primary hover:bg-accent"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> Escribir
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {datos && datos.clientes.length > 0 && (
          <p className="text-xs text-text-3">
            * Aproximado: suma el precio de lista de las visitas que tienen servicio. Las que no lo tienen no se cuentan.
          </p>
        )}
      </div>
    </div>
  );
}
