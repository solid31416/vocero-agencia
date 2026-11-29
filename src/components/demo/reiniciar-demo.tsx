"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";

/** Barbería — DEMO: el botón para dejar la barbería de ejemplo como nueva. */
export function ReiniciarDemo() {
  const router = useRouter();
  const [estado, setEstado] = useState<"listo" | "reiniciando" | "error">("listo");
  async function reiniciar() {
    if (!window.confirm("¿Reiniciar la demo? Se borra todo lo que se movió y vuelven los datos de ejemplo.")) return;
    setEstado("reiniciando");
    const r = await fetch("/api/demo/reiniciar", { method: "POST" }).catch(() => null);
    if (!r?.ok) return setEstado("error");
    setEstado("listo");
    router.refresh();
  }
  return (
    <button
      type="button"
      onClick={() => void reiniciar()}
      disabled={estado === "reiniciando"}
      className="inline-flex shrink-0 items-center gap-1.5 font-medium text-primary underline-offset-2 hover:underline disabled:opacity-60"
      data-reiniciar-demo
    >
      <RotateCcw className="h-3.5 w-3.5" />
      {estado === "reiniciando" ? "Reiniciando…" : estado === "error" ? "No se pudo, reintentar" : "Reiniciar ahora"}
    </button>
  );
}
