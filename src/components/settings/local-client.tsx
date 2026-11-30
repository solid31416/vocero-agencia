"use client";

import { useState } from "react";
import { CamposLocal, problemaDeLocal } from "@/components/barberia/campos-local";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { DatosLocal } from "@/lib/datos-local";

/** Barbería — Ajustes → Datos del local. */
export function LocalClient({ inicial, puedeEditar }: { inicial: DatosLocal; puedeEditar: boolean }) {
  const [datos, setDatos] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  async function guardar() {
    const problema = problemaDeLocal(datos);
    if (problema) return setAviso({ ok: false, texto: problema });
    setOcupado(true);
    setAviso(null);
    const res = await fetch("/api/settings/local", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(datos),
    }).catch(() => null);
    const r = (await res?.json().catch(() => null)) as {
      datos?: DatosLocal;
      error?: { message?: string };
    } | null;
    setOcupado(false);
    if (!res?.ok || !r?.datos) {
      return setAviso({ ok: false, texto: r?.error?.message ?? "No se pudo guardar. Intenta de nuevo." });
    }
    setDatos(r.datos);
    setAviso({ ok: true, texto: "Guardado. El agente puede tardar unos 5 minutos en usarlo." });
  }

  return (
    <Card className="max-w-2xl" data-datos-local>
      <CardHeader>
        <CardTitle>Datos del local</CardTitle>
        <CardDescription>
          Tu agente los usa para contestar. Llena solo lo que quieras que diga; los servicios y el horario los toma de
          sus propias pantallas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
        >
          <CamposLocal
            datos={datos}
            disabled={!puedeEditar || ocupado}
            onChange={(d) => {
              setDatos(d);
              setAviso(null);
            }}
          />
          {puedeEditar ? (
            <Button type="submit" disabled={ocupado}>
              {ocupado ? "Guardando…" : "Guardar"}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">Solo quien administra puede cambiarlos.</p>
          )}
          {aviso && (
            <p
              role={aviso.ok ? "status" : "alert"}
              className={aviso.ok ? "text-sm text-success-text" : "text-sm text-danger-text"}
            >
              {aviso.texto}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
