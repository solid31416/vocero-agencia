"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/**
 * Barbería — Ajustes → Servicios: lo que ofrece la barbería, con precio y
 * duración. El agente lo recibe con su conocimiento y contesta los precios
 * reales.
 */

type Servicio = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  durationMinutes: number;
  active: boolean;
};

type Borrador = {
  name: string;
  description: string;
  precio: string;
  durationMinutes: string;
  active: boolean;
};

/** "$250" si son pesos cerrados; con centavos, siempre dos: "$150.50". */
function pesos(cents: number): string {
  const decimales = cents % 100 === 0 ? 0 : 2;
  return `$${(cents / 100).toLocaleString("es-MX", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  })}`;
}

/** "250", "250.50", "$1,200" → centavos; null si no es un precio. */
function aCentavos(texto: string): number | null {
  const limpio = texto.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(limpio)) return null;
  return Math.round(Number(limpio) * 100);
}

export function ServiciosClient() {
  const [lista, setLista] = useState<Servicio[] | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const res = await fetch("/api/servicios").catch(() => null);
    if (res?.ok) setLista(((await res.json()) as { servicios: Servicio[] }).servicios);
    else setLista([]);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function abrir(s: Servicio | null) {
    setEditando(s?.id ?? "");
    setError(null);
    setBorrador({
      name: s?.name ?? "",
      description: s?.description ?? "",
      precio: s ? String(s.priceCents / 100) : "",
      durationMinutes: String(s?.durationMinutes ?? 30),
      active: s?.active ?? true,
    });
  }

  async function guardar() {
    if (!borrador) return;
    const priceCents = aCentavos(borrador.precio);
    if (priceCents === null) {
      setError("Escribe el precio en pesos, por ejemplo 250");
      return;
    }
    setGuardando(true);
    setError(null);
    const nuevo = editando === "";
    const res = await fetch(nuevo ? "/api/servicios" : `/api/servicios/${editando}`, {
      method: nuevo ? "POST" : "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: borrador.name,
        description: borrador.description.trim() || null,
        priceCents,
        durationMinutes: Number(borrador.durationMinutes),
        active: borrador.active,
      }),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(d?.error?.message ?? "No se pudo guardar. Revisa la conexión.");
      return;
    }
    setEditando(null);
    setBorrador(null);
    void cargar();
  }

  async function cambiarActivo(s: Servicio, active: boolean) {
    const res = await fetch(`/api/servicios/${s.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ active }),
    }).catch(() => null);
    if (res?.ok) void cargar();
  }

  if (lista === null) return <p className="text-sm text-text-3">Cargando…</p>;

  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
          <div className="space-y-1.5">
            <CardTitle>Servicios</CardTitle>
            <CardDescription>
              Lo que ofreces y cuánto cuesta. El agente usa estos precios al
              contestar; los inactivos no los menciona.
            </CardDescription>
          </div>
          {editando === null && (
            <Button size="sm" onClick={() => abrir(null)}>
              <Plus className="mr-1 h-4 w-4" /> Agregar
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          {lista.length === 0 && editando === null && (
            <p className="text-sm text-text-3">
              Aún no hay servicios. Agrega el corte, la barba y lo demás que
              ofreces.
            </p>
          )}
          {lista.map((s) => (
            <div
              key={s.id}
              className="flex items-start justify-between gap-3 rounded-sm border px-3 py-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-sm text-text-2">
                    {pesos(s.priceCents)} · {s.durationMinutes} min
                  </span>
                  {!s.active && <Badge variant="secondary">Inactivo</Badge>}
                </div>
                {s.description && <p className="text-sm text-text-3">{s.description}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  size="sm"
                  checked={s.active}
                  onCheckedChange={(v) => void cambiarActivo(s, v)}
                  label={s.active ? `Desactivar ${s.name}` : `Activar ${s.name}`}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => abrir(s)}
                  aria-label={`Editar ${s.name}`}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {editando !== null && borrador && (
        <Card>
          <CardHeader>
            <CardTitle>{editando === "" ? "Nuevo servicio" : `Editar ${borrador.name}`}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="s-name">Nombre</Label>
              <Input
                id="s-name"
                value={borrador.name}
                maxLength={80}
                onChange={(e) => setBorrador({ ...borrador, name: e.target.value })}
                placeholder="Corte de cabello"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="s-precio">Precio (pesos)</Label>
                <Input
                  id="s-precio"
                  inputMode="decimal"
                  value={borrador.precio}
                  onChange={(e) => setBorrador({ ...borrador, precio: e.target.value })}
                  placeholder="250"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="s-dur">Duración (min)</Label>
                <Input
                  id="s-dur"
                  type="number"
                  min={5}
                  max={480}
                  value={borrador.durationMinutes}
                  onChange={(e) =>
                    setBorrador({ ...borrador, durationMinutes: e.target.value })
                  }
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-desc">Descripción (opcional)</Label>
              <Input
                id="s-desc"
                value={borrador.description}
                onChange={(e) => setBorrador({ ...borrador, description: e.target.value })}
                placeholder="Incluye lavado y peinado"
              />
            </div>
            <div className="flex items-center gap-3">
              <Button onClick={guardar} disabled={guardando || !borrador.name.trim()}>
                {guardando ? "Guardando…" : "Guardar"}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  setEditando(null);
                  setBorrador(null);
                }}
              >
                Cancelar
              </Button>
              {error && <span className="text-sm text-destructive">{error}</span>}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
