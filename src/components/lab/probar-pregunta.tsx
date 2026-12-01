"use client";

import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Accion, TurnoSimulado } from "@/server/lab/simular";

function textoDeAccion(a: Accion): string {
  if (a.type === "handoff") {
    return `La conversación pasó a una persona (motivo: ${a.reason ?? "sin motivo"}).`;
  }
  if (a.type === "stage") return `Cambió la etapa del cliente a «${a.to}».`;
  return "Guardó una cita de prueba, que se borró al terminar.";
}

/**
 * Barbería — una sola pregunta al agente real, sin correr las personas ni el
 * juez. No califica: muestra lo que contestó para compararlo con Conocimiento.
 */
export function ProbarPregunta({ disabled }: { disabled: boolean }) {
  const [pregunta, setPregunta] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [turno, setTurno] = useState<TurnoSimulado | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function probar(e: React.FormEvent) {
    e.preventDefault();
    const texto = pregunta.trim();
    if (!texto || enviando || disabled) return;
    setEnviando(true);
    setError(null);
    setTurno(null);
    const res = await fetch("/api/lab/pregunta", {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Un nombre común: «Cliente de prueba» le llegaría al agente.
      body: JSON.stringify({ turns: [texto], contactName: "Alex" }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as {
      turns?: TurnoSimulado[];
      error?: { message?: string };
    } | null;
    setEnviando(false);
    const primero = data?.turns?.[0];
    if (res?.ok && primero) setTurno(primero);
    else {
      setError(
        data?.error?.message ??
          "No llegó el resultado. Espera 2 minutos antes de repetir: la prueba puede seguir en curso."
      );
    }
  }

  return (
    <Card className="mx-4 mt-4 shrink-0 sm:mx-6 sm:mt-6">
      <CardHeader>
        <CardTitle>Probar una pregunta</CardTitle>
        <CardDescription>
          Le hace una sola pregunta al agente. No manda WhatsApp y el chat de
          prueba se borra al terminar. Usa saldo de IA.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={(e) => void probar(e)} className="space-y-2">
          <Label htmlFor="lab-pregunta">Pregunta del cliente</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="lab-pregunta"
              className="min-w-0 flex-1 basis-56"
              placeholder="p. ej. ¿Qué horario tienen?"
              maxLength={2000}
              value={pregunta}
              onChange={(e) => setPregunta(e.target.value)}
              disabled={enviando}
            />
            <Button type="submit" disabled={disabled || enviando || !pregunta.trim()}>
              <Send className="h-4 w-4" />
              {enviando ? "Esperando respuesta…" : "Preguntar"}
            </Button>
          </div>
        </form>
        <div aria-live="polite" data-lab-respuesta>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {turno && (
            <div className="space-y-1.5 rounded-md border bg-background p-3 text-sm">
              <p>
                <span className="text-info">Cliente:</span> {turno.customer}
              </p>
              {turno.replies.map((r, i) => (
                <p key={i} className="whitespace-pre-wrap">
                  <span className="text-primary">Agente:</span> {r}
                </p>
              ))}
              {turno.replies.length === 0 && !turno.error && (
                <p className="text-muted-foreground">El agente no escribió una respuesta.</p>
              )}
              {turno.actions.map((a, i) => (
                <p key={i} className="text-muted-foreground">
                  Sistema: {textoDeAccion(a)}
                </p>
              ))}
              {turno.error && <p className="text-destructive">Error: {turno.error}</p>}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
