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
import {
  HorarioSemanal,
  resumenHorario,
  type WeeklyHours,
} from "@/components/settings/horario-semanal";

/**
 * Barbería — Ajustes → Barberos. Cada barbero es una agenda: el agente
 * pregunta con quién quiere el cliente y le ofrece los horarios de ese
 * barbero. Sin barberos, la barbería tiene una sola agenda.
 */

type Barbero = {
  id: string;
  name: string;
  description: string | null;
  weeklyHours: WeeklyHours | null;
  active: boolean;
  position: number;
};

type Borrador = {
  name: string;
  description: string;
  horarioPropio: boolean;
  weeklyHours: WeeklyHours;
  active: boolean;
};

export function BarberosClient() {
  const [lista, setLista] = useState<Barbero[] | null>(null);
  const [horarioNegocio, setHorarioNegocio] = useState<WeeklyHours>({});
  // null = cerrado; "" = alta; un id = editando ese.
  const [editando, setEditando] = useState<string | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorLista, setErrorLista] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const [res, cfg] = await Promise.all([
      fetch("/api/barberos").catch(() => null),
      fetch("/api/calendar/settings").catch(() => null),
    ]);
    if (res?.ok) setLista(((await res.json()) as { barberos: Barbero[] }).barberos);
    else setLista([]);
    if (cfg?.ok) {
      const d = (await cfg.json()) as { settings: { weeklyHours: WeeklyHours } };
      setHorarioNegocio(d.settings.weeklyHours);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function abrir(b: Barbero | null) {
    setEditando(b?.id ?? "");
    setError(null);
    setBorrador({
      name: b?.name ?? "",
      description: b?.description ?? "",
      horarioPropio: !!b?.weeklyHours,
      weeklyHours: b?.weeklyHours ?? horarioNegocio,
      active: b?.active ?? true,
    });
  }

  /** Si tiene citas por venir, el servidor pide confirmarlo antes de desactivarlo. */
  async function mandarCambios(
    id: string,
    cambios: Record<string, unknown>
  ): Promise<{ ok: true } | { ok: false; message: string | null }> {
    const pedir = (body: Record<string, unknown>) =>
      fetch(`/api/barberos/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => null);
    type Fallo = { error?: { code?: string; message?: string } } | null;
    let res = await pedir(cambios);
    let fallo = res?.ok ? null : ((await res?.json().catch(() => null)) as Fallo | undefined);
    if (fallo?.error?.code === "has_bookings") {
      if (!window.confirm(`${fallo.error.message}\n\n¿Desactivarlo de todos modos?`)) {
        return { ok: false, message: null };
      }
      res = await pedir({ ...cambios, aunqueTengaCitas: true });
      fallo = res?.ok ? null : ((await res?.json().catch(() => null)) as Fallo | undefined);
    }
    if (res?.ok) return { ok: true };
    return { ok: false, message: fallo?.error?.message ?? "No se pudo guardar. Revisa la conexión." };
  }

  async function guardar() {
    if (!borrador) return;
    setGuardando(true);
    setError(null);
    const datos = {
      name: borrador.name,
      description: borrador.description.trim() || null,
      weeklyHours: borrador.horarioPropio ? borrador.weeklyHours : null,
      active: borrador.active,
    };
    if (editando) {
      const r = await mandarCambios(editando, datos);
      setGuardando(false);
      if (!r.ok) {
        setError(r.message);
        return;
      }
    } else {
      const res = await fetch("/api/barberos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(datos),
      }).catch(() => null);
      setGuardando(false);
      if (!res?.ok) {
        const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(d?.error?.message ?? "No se pudo guardar. Revisa la conexión.");
        return;
      }
    }
    setEditando(null);
    setBorrador(null);
    void cargar();
  }

  async function cambiarActivo(b: Barbero, active: boolean) {
    setErrorLista(null);
    const r = await mandarCambios(b.id, { active });
    if (r.ok) void cargar();
    else setErrorLista(r.message);
  }

  if (lista === null) return <p className="text-sm text-text-3">Cargando…</p>;

  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
          <div className="space-y-1.5">
            <CardTitle>Barberos</CardTitle>
            <CardDescription>
              Cada barbero tiene su propia agenda con el mismo WhatsApp. El agente
              pregunta con quién quiere el cliente y ofrece sus horarios; si le da
              igual, ofrece el primero libre.
            </CardDescription>
          </div>
          {editando === null && (
            <Button size="sm" onClick={() => abrir(null)}>
              <Plus className="mr-1 h-4 w-4" /> Agregar
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-2">
          {errorLista && (
            <p role="alert" className="text-sm text-danger-text">
              {errorLista}
            </p>
          )}
          {lista.length === 0 && editando === null && (
            <p className="text-sm text-text-3">
              Aún no hay barberos: todas las citas van a una sola agenda, la de la
              barbería. Agrega a tu equipo para que cada uno tenga la suya.
            </p>
          )}
          {lista.map((b) => (
            <div
              key={b.id}
              className="flex items-start justify-between gap-3 rounded-sm border px-3 py-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{b.name}</span>
                  {!b.active && <Badge variant="secondary">Inactivo</Badge>}
                </div>
                {b.description && <p className="text-sm text-text-2">{b.description}</p>}
                <p className="text-xs text-text-3">
                  {b.weeklyHours
                    ? resumenHorario(b.weeklyHours)
                    : "Horario de la barbería"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Switch
                  size="sm"
                  checked={b.active}
                  onCheckedChange={(v) => void cambiarActivo(b, v)}
                  label={b.active ? `Desactivar a ${b.name}` : `Activar a ${b.name}`}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => abrir(b)}
                  aria-label={`Editar a ${b.name}`}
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
            <CardTitle>{editando === "" ? "Nuevo barbero" : `Editar a ${borrador.name}`}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="b-name">Nombre</Label>
              <Input
                id="b-name"
                value={borrador.name}
                maxLength={60}
                onChange={(e) => setBorrador({ ...borrador, name: e.target.value })}
                placeholder="Toño"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="b-desc">Qué atiende (lo lee el agente)</Label>
              <Input
                id="b-desc"
                value={borrador.description}
                maxLength={200}
                onChange={(e) => setBorrador({ ...borrador, description: e.target.value })}
                placeholder="Cortes clásicos, fade y barba"
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-sm border px-3 py-2.5">
              <div>
                <p className="text-sm font-semibold">Horario propio</p>
                <p className="text-xs text-text-3">
                  Apagado: trabaja el horario de la barbería.
                </p>
              </div>
              <Switch
                checked={borrador.horarioPropio}
                onCheckedChange={(v) => setBorrador({ ...borrador, horarioPropio: v })}
                label="Horario propio"
              />
            </div>
            {borrador.horarioPropio && (
              <HorarioSemanal
                value={borrador.weeklyHours}
                onChange={(weeklyHours) => setBorrador({ ...borrador, weeklyHours })}
              />
            )}
            <div className="flex items-center justify-between gap-3 rounded-sm border px-3 py-2.5">
              <div>
                <p className="text-sm font-semibold">Activo</p>
                <p className="text-xs text-text-3">
                  Inactivo: no se le ofrecen horarios. Sus citas se quedan; pásalas a otro desde Citas.
                </p>
              </div>
              <Switch
                checked={borrador.active}
                onCheckedChange={(v) => setBorrador({ ...borrador, active: v })}
                label="Activo"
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
