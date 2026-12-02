"use client";

import { useState } from "react";
import Link from "next/link";
import { URL_POR_MARCAR } from "@/lib/por-marcar";
import { longDayLabel } from "@/lib/time/calendar";
import { dayIsoInTz } from "@/lib/time/slots";
import { bookingTitle, type Booking } from "./booking-look";

/**
 * Barbería — las citas que ya pasaron y nadie cerró. Sin marcarlas, el cliente
 * no cuenta en Clientes frecuentes ni le llega «Vuelve por tu corte».
 */
export function SinCerrar({
  citas,
  timezone,
  onSelect,
}: {
  citas: Booking[];
  /** La del negocio. */
  timezone: string;
  onSelect: (b: Booking) => void;
}) {
  const [abierta, setAbierta] = useState(false);
  if (citas.length === 0) return null;
  return (
    <div className="px-4 pb-2 text-sm sm:px-6" data-sin-cerrar={citas.length}>
      <div className="rounded-sm bg-warning-tint px-3 py-2 text-warning-text">
        <button
          type="button"
          aria-expanded={abierta}
          onClick={() => setAbierta((a) => !a)}
          className="flex w-full items-center justify-between gap-3 text-left font-semibold"
        >
          <span>
            {citas.length === 1 ? "1 cita pasada sin cerrar" : `${citas.length} citas pasadas sin cerrar`}
          </span>
          <span className="shrink-0 underline">{abierta ? "Ocultar" : "Ver"}</span>
        </button>
        {abierta && (
          <>
            <p className="mt-1 text-xs">
              Márcalas con un clic en{" "}
              <Link href={URL_POR_MARCAR} className="font-semibold underline underline-offset-2">
                Por marcar
              </Link>
              , o ábrelas aquí. Las realizadas cuentan en Clientes frecuentes y en «Vuelve por tu corte».
            </p>
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
              {citas.map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(b)}
                    className="text-left underline underline-offset-2"
                  >
                    {bookingTitle(b)}: {longDayLabel(dayIsoInTz(new Date(b.scheduledAtUtc), timezone))}, {b.time}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
