"use client";

import { createRoot, type Root } from "react-dom/client";
import { AlertCircle, Trophy } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Módulo de la agencia — las tres piezas con movimiento del CRM: la silueta
 * mientras carga, el aviso al guardar y el festejo de una venta. Las
 * animaciones están en `src/app/movimiento.css`.
 */

function Renglon({ avatar }: { avatar: boolean }) {
  return (
    <div className="flex items-center gap-3 py-3">
      {avatar && <i className="h-10 w-10 shrink-0 !rounded-full" />}
      <div className="min-w-0 flex-1 space-y-2">
        <i className="h-3 w-2/5" />
        <i className="h-2.5 w-4/5" />
      </div>
    </div>
  );
}

/**
 * La forma de lo que está por llegar. `texto` no se ve, pero lo lee el lector
 * de pantalla.
 */
export function Esqueleto({
  tipo = "tarjetas",
  n = 5,
  texto = "Cargando…",
  className,
}: {
  tipo?: "chats" | "tarjetas" | "tablero";
  n?: number;
  texto?: string;
  className?: string;
}) {
  const lugares = Array.from({ length: n }, (_, i) => i);
  return (
    <div role="status" data-esqueleto={tipo} className={cn("mov-esqueleto", className)}>
      <span className="sr-only">{texto}</span>
      <div aria-hidden>
        {tipo === "chats" && lugares.map((i) => <Renglon key={i} avatar />)}
        {tipo === "tarjetas" && (
          <div className="space-y-2">
            {lugares.map((i) => (
              <div key={i} className="rounded-lg border px-4">
                <Renglon avatar={false} />
              </div>
            ))}
          </div>
        )}
        {tipo === "tablero" && (
          <div className="flex gap-3">
            {lugares.map((i) => (
              <div key={i} className="w-64 shrink-0 space-y-2 rounded-lg border bg-subtle p-3">
                <i className="mb-3 h-3.5 w-1/2" />
                {/* Columnas de distinto largo, como un tablero de verdad. */}
                {Array.from({ length: 3 - (i % 3) }, (_, j) => (
                  <div key={j} className="rounded-md border bg-card px-3">
                    <Renglon avatar />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Palomita() {
  return (
    <svg viewBox="0 0 16 16" className="mov-palomita h-4 w-4 shrink-0" aria-hidden>
      <circle cx="8" cy="8" r="8" fill="var(--success-soft)" />
      <path
        d="M4.6 8.3 7 10.6l4.4-4.9"
        pathLength={1}
        fill="none"
        stroke="var(--success-text)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Lo que pasó al guardar: palomita si quedó, sacudida corta si no. */
export function AvisoGuardar({
  aviso,
  chico = false,
}: {
  aviso: { ok: boolean; texto: string } | null;
  chico?: boolean;
}) {
  if (!aviso) return null;
  return (
    <span
      role="status"
      data-aviso-guardar={aviso.ok ? "ok" : "error"}
      className={cn(
        "flex items-center gap-1.5",
        chico ? "text-xs" : "text-sm",
        aviso.ok ? "mov-aviso text-success-text" : "mov-aviso-error text-danger-text"
      )}
    >
      {aviso.ok ? <Palomita /> : <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />}
      <span>{aviso.texto}</span>
    </span>
  );
}

const COLORES = ["var(--accent)", "var(--success)", "var(--warning)", "var(--info)"];
// Posiciones fijas: se ven repartidas y el festejo siempre es el mismo.
const PAPELITOS = Array.from({ length: 16 }, (_, i) => {
  const lado = i % 2 === 0 ? 1 : -1;
  return {
    "--x": `${lado * (46 + ((i * 37) % 120))}px`,
    "--y": `${-34 + ((i * 53) % 130)}px`,
    "--giro": `${lado * (120 + ((i * 71) % 240))}deg`,
    "--espera": `${110 + ((i * 29) % 90)}ms`,
    background: COLORES[i % COLORES.length],
  } as React.CSSProperties;
});

function VentaGanada({ titulo, detalle }: { titulo: string; detalle?: string }) {
  return (
    // No estorba: deja pasar los clics y se va sola.
    <div className="pointer-events-none fixed inset-x-0 top-16 z-[80] flex justify-center px-4" data-venta-ganada>
      <div className="relative">
        <div aria-hidden className="absolute inset-0 flex items-center justify-center">
          {PAPELITOS.map((estilo, i) => (
            <span key={i} className="mov-papelito absolute h-2 w-1.5 rounded-[1px]" style={estilo} />
          ))}
        </div>
        <div role="status" className="mov-venta relative flex items-center gap-3 rounded-lg border bg-popover px-5 py-3 shadow-pop">
          <span className="mov-trofeo flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-text">
            <Trophy className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold tracking-tight">{titulo}</span>
            {detalle && <span className="block max-w-[60vw] truncate text-xs text-text-2 sm:max-w-xs">{detalle}</span>}
          </span>
        </div>
      </div>
    </div>
  );
}

let enPantalla: { root: Root; nodo: HTMLElement; reloj: number } | null = null;
function quitar() {
  if (!enPantalla) return;
  const { root, nodo, reloj } = enPantalla;
  enPantalla = null;
  window.clearTimeout(reloj);
  root.unmount();
  nodo.remove();
}

/**
 * Festeja una venta. Llamarla solo cuando el servidor ya confirmó el cambio de
 * etapa: festejar algo que no se guardó sería peor que no festejar.
 */
export function celebrarVenta(titulo: string, detalle?: string): void {
  if (typeof document === "undefined") return;
  quitar();
  const nodo = document.createElement("div");
  document.body.appendChild(nodo);
  const root = createRoot(nodo);
  enPantalla = { root, nodo, reloj: window.setTimeout(quitar, 1950) };
  root.render(<VentaGanada titulo={titulo} detalle={detalle} />);
}
