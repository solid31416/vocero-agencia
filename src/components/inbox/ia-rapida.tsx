"use client";

import { useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";
import { IconoIa } from "@/components/ui/iconos-vivos";
import { cn } from "@/lib/utils";
import type { ConversationDto } from "@/lib/types";

type DuracionPausa = "1h" | "manana" | "indefinida";

/** Las mismas tres duraciones que el panel de Detalles (076). */
const OPCIONES_PAUSA: { valor: DuracionPausa; etiqueta: string }[] = [
  { valor: "1h", etiqueta: "1 hora" },
  { valor: "manana", etiqueta: "Hasta mañana" },
  { valor: "indefinida", etiqueta: "Indefinida" },
];

/**
 * Módulo de la agencia (Treviño AI, traído de Domos) — La IA de la
 * conversación, a la mano, junto al nombre del contacto.
 *
 * Manda exactamente el mismo PATCH que el interruptor de Detalles
 * (`onPatchConversation`): con atención humana o en pausa, un toque la
 * reactiva (`reactivate` / `aiEnabled: true`); activa, pregunta por cuánto
 * se pausa (076) antes de pausarla.
 */
export function IaRapida({
  conversation,
  onPatchConversation,
}: {
  conversation: ConversationDto;
  onPatchConversation: (patch: {
    aiEnabled?: boolean;
    reactivate?: boolean;
    pauseFor?: DuracionPausa;
  }) => Promise<void>;
}) {
  const traspaso = Boolean(conversation.handoffAt);
  const activa = conversation.aiEnabled && !traspaso;
  const [eligiendo, setEligiendo] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  // Cambiar de conversación cierra el menú.
  const [idVisto, setIdVisto] = useState(conversation.id);
  if (idVisto !== conversation.id) {
    setIdVisto(conversation.id);
    setEligiendo(false);
  }

  // El menú se cierra al hacer clic fuera o con Escape.
  useEffect(() => {
    if (!eligiendo) return;
    const fuera = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setEligiendo(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEligiendo(false);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", escape);
    };
  }, [eligiendo]);

  const texto = traspaso ? "Humano · Reanudar IA" : activa ? "IA activa" : "IA en pausa · Reanudar";
  const accion = traspaso
    ? "Reanudar la IA (ahora la atiende una persona)"
    : activa
      ? "Pausar la IA en esta conversación"
      : "Reanudar la IA en esta conversación";

  return (
    <span ref={ref} className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={() => {
          if (activa) {
            setEligiendo((v) => !v);
            return;
          }
          void onPatchConversation(traspaso ? { reactivate: true } : { aiEnabled: true });
        }}
        aria-label={accion}
        title={accion}
        aria-pressed={activa}
        aria-expanded={activa ? eligiendo : undefined}
        className={cn(
          "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5 tracking-normal transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          activa
            ? "border-success-soft bg-success-tint text-success-text hover:opacity-80"
            : "border-warning-soft bg-warning-tint text-warning-text hover:opacity-80"
        )}
      >
        {traspaso ? (
          <UserRound className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
        ) : (
          <IconoIa activa={activa} className="h-3.5 w-3.5" />
        )}
        <span className="whitespace-nowrap">{texto}</span>
      </button>

      {eligiendo && activa && (
        <span
          role="group"
          aria-label="Pausar la IA"
          className="absolute left-0 top-full z-30 mt-1.5 block w-56 rounded-md border bg-background p-2.5 text-left shadow-lg"
        >
          {/* Va dentro del <p> del encabezado: solo elementos en línea. */}
          <span className="block text-[12px] font-medium tracking-normal">¿Por cuánto tiempo pausas la IA?</span>
          <span className="mt-0.5 block text-[11px] font-normal tracking-normal text-text-3">
            Al terminar, vuelve a contestar cuando el cliente escriba.
          </span>
          <span className="mt-2 grid gap-1">
            {OPCIONES_PAUSA.map((o) => (
              <button
                key={o.valor}
                type="button"
                onClick={() => {
                  setEligiendo(false);
                  void onPatchConversation({ aiEnabled: false, pauseFor: o.valor });
                }}
                className="rounded-md border px-2 py-1 text-left text-[12px] font-medium tracking-normal hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {o.etiqueta}
              </button>
            ))}
          </span>
        </span>
      )}
    </span>
  );
}
