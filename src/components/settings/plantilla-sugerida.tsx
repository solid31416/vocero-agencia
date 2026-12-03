"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Barbería (2026-12-03) — la plantilla sugerida de cada aviso, con un botón
 * para mandarla a Meta tal cual. Cada barbería conecta su propio número, así
 * que empieza sin plantillas: con esto no hay que copiar el texto a mano.
 *
 * Usa el mismo camino que Ajustes → Plantillas (`POST /api/templates`). Si ya
 * existe una con ese nombre, dice en qué va en vez de mandarla otra vez.
 */

type Existente = { name: string; status: string; rejectionReason?: string | null };

const ESTADO: Record<string, string> = {
  approved: "✅ Ya está aprobada: elígela arriba",
  pending: "⏳ Ya la mandaste: Meta la está revisando (de minutos a 24 h)",
  rejected: "❌ Meta la rechazó",
  draft: "📝 Quedó como borrador: revísala en Plantillas",
};

export function PlantillaSugerida({
  nombre,
  categoria,
  cuerpo,
  ejemplos,
  puedeEditar,
}: {
  /** Nombre en Meta: minúsculas y guion bajo. */
  nombre: string;
  categoria: "UTILITY" | "MARKETING";
  cuerpo: string;
  /** Un ejemplo por variable, en orden (lo ve quien revisa en Meta). */
  ejemplos: string[];
  puedeEditar: boolean;
}) {
  const [existente, setExistente] = useState<Existente | null>(null);
  const [mandando, setMandando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    if (!puedeEditar) return;
    void fetch("/api/templates")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { templates: Existente[] } | null) => {
        setExistente(d?.templates.find((t) => t.name === nombre) ?? null);
      })
      .catch(() => {});
  }, [nombre, puedeEditar]);

  async function crear() {
    const tipo = categoria === "UTILITY" ? "Utilidad" : "Marketing";
    if (!window.confirm(`Se manda a Meta para aprobación la plantilla «${nombre}» (${tipo}) con este texto. ¿Seguimos?`)) return;
    setMandando(true);
    setAviso(null);
    const res = await fetch("/api/templates", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: nombre, language: "es_MX", category: categoria, body: cuerpo, examples: ejemplos }),
    }).catch(() => null);
    setMandando(false);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return setAviso({ ok: false, texto: d?.error?.message ?? "No se pudo mandar a Meta" });
    }
    const d = (await res.json().catch(() => null)) as { template?: Existente } | null;
    setExistente(d?.template ?? { name: nombre, status: "pending" });
    setAviso({ ok: true, texto: "Enviada a Meta. Cuando la aprueben aparece arriba para elegirla." });
  }

  return (
    <div className="space-y-2" data-plantilla-sugerida={nombre}>
      <p className="rounded-md bg-subtle p-2 font-mono text-xs">{cuerpo}</p>
      {puedeEditar && (
        <div className="flex flex-wrap items-center gap-2">
          {existente ? (
            <span className="text-xs">
              {ESTADO[existente.status] ?? existente.status} («{nombre}»)
              {existente.status === "rejected" && existente.rejectionReason ? `: ${existente.rejectionReason}` : ""}
            </span>
          ) : (
            <Button size="sm" variant="outline" disabled={mandando} onClick={() => void crear()}>
              {mandando ? "Mandando…" : "Crear esta plantilla en Meta"}
            </Button>
          )}
          {aviso && (
            <span role="status" className={cn("text-xs", aviso.ok ? "text-success-text" : "text-danger-text")}>
              {aviso.texto}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
