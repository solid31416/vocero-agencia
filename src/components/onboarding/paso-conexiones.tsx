"use client";

import Link from "next/link";
import { ArrowRight, Check, FlaskConical, Power } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import type { EstadoConexiones } from "@/server/barberia/conexiones";

/**
 * Barbería — paso «WhatsApp y agente» del asistente: IA, agente y WhatsApp con
 * lo que falta de cada uno, y el botón para encender el agente al final. Todo
 * sale del servidor (`conexiones`); aquí solo se pinta y se manda.
 */
export function PasoConexiones({
  conexiones,
  ocupado,
  correr,
  enviar,
  siguiente,
}: {
  conexiones: EstadoConexiones;
  ocupado: boolean;
  correr: (fn: () => Promise<string | null>, avanzar?: boolean) => Promise<void>;
  enviar: (url: string, method: string, body: unknown) => Promise<string | null>;
  siguiente: () => void;
}) {
  const cargarRol = () =>
    correr(
      () => enviar("/api/agent/profile/preset", "POST", { role: "barberia", soloSiVacio: true }),
      false
    );
  const encender = () => correr(() => enviar("/api/agent/profile", "PUT", { enabled: true }), false);

  return (
    <div className="space-y-4" data-arranque-conexiones>
      <div>
        <h2 className="text-lg font-semibold">Que tu agente agende solo</h2>
        <p className="text-sm text-muted-foreground">
          Puedes dejarlo para después: tu barbería ya agenda a mano sin esto. Cuando regreses, aquí verás qué falta.
        </p>
      </div>

      <ol className="divide-y rounded-md border">
        {conexiones.pasos.map((p) => (
          <li key={p.key} className="flex flex-wrap items-start gap-3 p-3" data-conexion={p.key} data-listo={p.listo}>
            <span
              aria-hidden
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                p.listo ? "bg-success-tint text-success-text" : "border bg-muted"
              )}
            >
              {p.listo && <Check className="h-4 w-4" strokeWidth={2.5} />}
            </span>
            <div className="min-w-48 flex-1">
              <p className="font-medium">
                {p.titulo}
                <span className="sr-only">{p.listo ? " (listo)" : " (pendiente)"}</span>
              </p>
              <p className="text-sm text-muted-foreground">{p.descripcion}</p>
              {!p.listo && p.aviso && <p className="mt-1 text-sm text-warning-text">{p.aviso}</p>}
            </div>
            {p.key === "agente" && conexiones.faltaRol ? (
              <Button size="sm" disabled={ocupado} onClick={() => void cargarRol()} data-cargar-rol-arranque>
                {ocupado ? "Cargando…" : "Cargar su rol"}
              </Button>
            ) : (
              <Link
                href={p.href}
                className={
                  p.listo
                    ? "text-sm text-muted-foreground underline underline-offset-2"
                    : buttonVariants({ size: "sm", variant: "outline" })
                }
              >
                {p.listo ? "Revisar" : p.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>

      {conexiones.encendido ? (
        <p className="text-sm" data-agente-encendido>
          {conexiones.completo
            ? "Tu agente está encendido. Puedes apagarlo cuando quieras en Agente."
            : "Tu agente está encendido, pero le falta lo que ves arriba para contestar."}
        </p>
      ) : conexiones.puedeEncender ? (
        <div className="rounded-lg border border-primary bg-brand-tint p-3">
          <p className="text-sm">Todo está listo. Al encenderlo, empieza a contestar por WhatsApp.</p>
          <Button className="mt-2" disabled={ocupado} onClick={() => void encender()} data-encender-agente>
            <Power className="h-4 w-4" aria-hidden /> {ocupado ? "Encendiendo…" : "Encender el agente"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          Tu agente está apagado y no le contesta a nadie. Cuando los tres estén listos, aquí podrás encenderlo.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button onClick={siguiente} variant={conexiones.completo ? "default" : "outline"}>
          {conexiones.completo ? "Seguir" : "Hacerlo después"} <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
        {conexiones.puedeProbar && (
          <Link href="/lab" className={buttonVariants({ variant: "outline" })}>
            <FlaskConical className="h-4 w-4" aria-hidden /> Probarlo en el Laboratorio
          </Link>
        )}
      </div>
    </div>
  );
}
