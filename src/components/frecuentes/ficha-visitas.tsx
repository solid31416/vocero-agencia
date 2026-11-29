"use client";

import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { pesos } from "@/lib/caja";
import { ESTADO_TEXTO, haceTexto, ritmoTexto, type EstadoCliente, type PerfilCliente } from "@/lib/frecuentes";

/**
 * Barbería — la ficha de visitas de un cliente en el panel de la Bandeja:
 * cuántas veces vino, cuánto ha dejado, con quién se corta y si ya le toca.
 * Con la bandera apagada la ruta da 404 y aquí no se dibuja nada.
 */

type Historial = {
  perfil: PerfilCliente | null;
  ultimas: { en: string; barbero: string | null; servicio: string | null; pagadoCents: number | null }[];
};

export const ESTADO_CLASE: Record<EstadoCliente, string> = {
  agendado: "bg-brand-tint text-primary",
  nuevo: "bg-subtle text-text-2",
  al_dia: "bg-success-tint text-success-text",
  le_toca: "bg-warning-tint text-warning-text",
  perdido: "bg-danger-tint text-danger-text",
};

export function EstadoBadge({ estado }: { estado: EstadoCliente }) {
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", ESTADO_CLASE[estado])}>
      {ESTADO_TEXTO[estado]}
    </span>
  );
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "2-digit" }).replace(".", "");

export function FichaVisitas({ contactId, refreshKey = 0 }: { contactId: string; refreshKey?: number }) {
  const [h, setH] = useState<Historial | null>(null);
  const [apagado, setApagado] = useState(false);

  useEffect(() => {
    let vivo = true;
    fetch(`/api/contacts/${contactId}/historial`)
      .then(async (r) => {
        if (r.status === 404) return vivo && setApagado(true);
        if (r.ok && vivo) setH((await r.json()) as Historial);
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [contactId, refreshKey]);

  if (apagado || !h) return null;
  const p = h.perfil;
  return (
    <section className="border-b p-4" data-ficha-visitas>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="kicker flex items-center gap-1.5">
          Visitas {p?.frecuente && <Star className="h-3.5 w-3.5 fill-current text-warning-text" aria-label="Cliente frecuente" />}
        </p>
        {p && <EstadoBadge estado={p.estado} />}
      </div>
      {!p ? (
        <p className="text-xs text-text-3">Todavía no tiene visitas registradas. Cuenta cuando su cita se marca realizada.</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[13px]">
            <div>
              <dt className="text-[11px] text-text-3">Visitas</dt>
              <dd className="font-semibold tabular-nums" data-visitas={p.visitas}>
                {p.visitas}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-text-3">Ha dejado{p.gastoEstimado ? " (aprox.)" : ""}</dt>
              <dd className="font-semibold tabular-nums">{pesos(p.gastoCents)}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-text-3">Última vez</dt>
              <dd>{haceTexto(p.diasDesdeUltima)}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-text-3">Viene</dt>
              <dd>{p.cadaDias === null ? "1ª visita" : ritmoTexto(p.cadaDias)}</dd>
            </div>
            {p.barberoFavorito && (
              <div>
                <dt className="text-[11px] text-text-3">Se corta con</dt>
                <dd>{p.barberoFavorito}</dd>
              </div>
            )}
            {p.servicioFavorito && (
              <div>
                <dt className="text-[11px] text-text-3">Pide</dt>
                <dd>{p.servicioFavorito}</dd>
              </div>
            )}
          </dl>
          <p className="mt-2 text-xs text-text-3">
            {p.proximaCita
              ? `Próxima cita: ${fecha(p.proximaCita)}.`
              : p.estado === "le_toca" || p.estado === "perdido"
                ? `Le tocaba volver hacia el ${fecha(p.vuelveHacia)}.`
                : `Le tocaría volver hacia el ${fecha(p.vuelveHacia)}.`}
          </p>
          {h.ultimas.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs">
              {h.ultimas.map((v) => (
                <li key={v.en} className="flex justify-between gap-2">
                  <span className="truncate">
                    {fecha(v.en)} · {v.servicio ?? "Cita"}
                    {v.barbero ? ` con ${v.barbero}` : ""}
                  </span>
                  {v.pagadoCents !== null && <span className="tabular-nums text-text-3">{pesos(v.pagadoCents)}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
