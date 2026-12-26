import { cn } from "@/lib/utils";
import type { NivelEspera } from "@/lib/esperando";

/**
 * Módulo de la agencia — íconos que se mueven porque dicen algo: qué tan cerca
 * está un cliente de comprar, cuánto lleva esperando, si la IA lo atiende, que llegó
 * un mensaje o que ya leyeron el tuyo. Van dibujados aquí (y no
 * como emoji) para poder mover cada parte por separado; las animaciones están
 * en `src/app/movimiento.css`. Son adorno: el texto de al lado dice lo mismo.
 */

/** Aquí y no en `lib/termometro`: no todos los CRM tienen termómetro. */
type Temperatura = "caliente" | "tibia" | "fria";

const TRAZO = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** Llama, sol con nube o copo. Toma el color del texto. */
export function IconoTemperatura({ temperatura, className }: { temperatura: Temperatura; className?: string }) {
  const comun = { ...TRAZO, "data-icono-vivo": temperatura, className: cn("mov-vivo shrink-0", className) };
  if (temperatura === "caliente") {
    return (
      <svg {...comun} stroke="none">
        <path
          className="mov-llama"
          fill="currentColor"
          d="M12 2q1 4.5 4.3 7.2T19.6 15a7.6 7.6 0 0 1-15.2 0 5.4 5.4 0 0 1 1.1-3.3 1.1 1.1 0 0 0 5.2 0c0-2.1-1.4-3.3-1.4-5.3Q9.3 4 12 2z"
        />
        <path
          className="mov-llama-centro"
          fill="var(--warning)"
          d="M12.3 12.2c1.7 1.6 3 2.9 3 4.8a3.3 3.3 0 0 1-6.6 0c0-1.3.8-2.1 1.5-2.7.9-.7 1.7-1.2 2.1-2.1z"
        />
      </svg>
    );
  }
  if (temperatura === "tibia") {
    return (
      <svg {...comun}>
        <path className="mov-rayos" d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41" />
        <path d="M15.947 12.65a4 4 0 0 0-5.925-4.128" />
        <path className="mov-nube" d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z" />
      </svg>
    );
  }
  return (
    <svg {...comun}>
      <path
        className="mov-copo"
        d="m10 20-1.25-2.5L6 18M10 4 8.75 6.5 6 6M14 20l1.25-2.5L18 18M14 4l1.25 2.5L18 6M17 21l-3-6h-4M17 3l-3 6 1.5 3M2 12h6.5L10 9M20 10l-1.5 2 1.5 2M22 12h-6.5L14 15M4 10l1.5 2L4 14M7 21l3-6-1.5-3M7 3l3 6h4"
      />
    </svg>
  );
}

/**
 * Reloj de arena: quieto mientras la espera es corta, cae la arena cuando ya
 * lleva rato y va más rápido cuando se pasó. Así solo se mueve lo que urge.
 */
export function RelojArena({ nivel, className }: { nivel: NivelEspera; className?: string }) {
  return (
    <svg {...TRAZO} data-icono-vivo={`reloj-${nivel}`} className={cn("mov-vivo mov-reloj shrink-0", className)}>
      <g className="mov-reloj-giro">
        <path
          className="mov-arena-arriba"
          fill="currentColor"
          stroke="none"
          d="M8.2 3.2h7.6v3a1 1 0 0 1-.3.7L12 10.4 8.5 6.9a1 1 0 0 1-.3-.7z"
        />
        <path
          className="mov-arena-abajo"
          fill="currentColor"
          stroke="none"
          d="M8.2 20.8h7.6v-3a1 1 0 0 0-.3-.7L12 13.6l-3.5 3.5a1 1 0 0 0-.3.7z"
        />
        <path className="mov-arena-hilo" strokeWidth={1.2} d="M12 10.5V20" />
        <path d="M5 22h14M5 2h14M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2" />
      </g>
    </svg>
  );
}

/**
 * El robot de «IA activa»: despierto mira a los lados y parpadea; en pausa
 * duerme, quieto. Así se nota de reojo si la IA está contestando este chat.
 */
export function IconoIa({ activa, className }: { activa: boolean; className?: string }) {
  return (
    <svg
      {...TRAZO}
      strokeWidth={1.8}
      data-icono-vivo={activa ? "ia-activa" : "ia-pausa"}
      className={cn("mov-vivo shrink-0", className)}
    >
      <path className={activa ? "mov-bot-antena" : undefined} d="M12 8V4H8" />
      <rect width="16" height="12" x="4" y="8" rx="2" />
      <path d="M2 14h2M20 14h2" />
      {activa ? (
        <path className="mov-bot-ojos" strokeWidth={2.2} d="M9 13v2M15 13v2" />
      ) : (
        <>
          <path d="M8 14.4h2.2M13.8 14.4H16" />
          <path strokeWidth={1.5} d="M16.6 1.6h3.6l-3.6 3.8h3.6" />
        </>
      )}
    </svg>
  );
}

/**
 * Campana que repica al montarse si `suena`: para repetirlo, cámbiale la `key`.
 * `veces` es cuántos repiques da antes de quedarse quieta.
 */
export function Campana({ suena, veces = 1, className }: { suena: boolean; veces?: number; className?: string }) {
  return (
    <svg
      {...TRAZO}
      strokeWidth={1.8}
      data-icono-vivo={suena ? "campana-suena" : "campana"}
      className={cn("mov-vivo shrink-0", className)}
      style={suena ? ({ "--repiques": veces } as React.CSSProperties) : undefined}
    >
      <path className={suena ? "mov-badajo" : undefined} d="M10.268 21a2 2 0 0 0 3.464 0" />
      <path
        className={suena ? "mov-campana" : undefined}
        d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"
      />
    </svg>
  );
}

/**
 * Enviado (una), entregado (dos) y leído (dos azules). Con `cambio`, la segunda
 * se dibuja al entregarse y el azul se pinta encima al leerse; sin él, quietas:
 * al abrir un chat no se mueven todas a la vez.
 */
export function Palomitas({
  estado,
  cambio,
  className,
}: {
  estado: "sent" | "delivered" | "read";
  cambio: boolean;
  className?: string;
}) {
  const leido = estado === "read";
  const dibuja = (retraso?: boolean) => (cambio ? cn("mov-tilde", retraso && "mov-tilde-2") : undefined);
  return (
    <svg
      {...TRAZO}
      strokeWidth={1.7}
      data-icono-vivo={`palomita-${estado}`}
      className={cn("mov-vivo shrink-0", leido ? "text-[#53bdeb]" : "text-text-4", className)}
    >
      {estado === "sent" ? (
        <path className={dibuja()} pathLength={1} d="M20 6 9 17l-5-5" />
      ) : (
        <>
          {leido && cambio && <path stroke="var(--text-4)" d="M18 6 7 17l-5-5m20-2-7.5 7.5L13 16" />}
          <path className={leido ? dibuja() : undefined} pathLength={1} d="M18 6 7 17l-5-5" />
          <path className={dibuja(leido)} pathLength={1} d="m22 10-7.5 7.5L13 16" />
        </>
      )}
    </svg>
  );
}
