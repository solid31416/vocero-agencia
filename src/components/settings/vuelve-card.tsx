"use client";

import { useCallback, useEffect, useState } from "react";
import { Scissors } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { SoloAdministracion } from "@/components/power-user";
import { Button } from "@/components/ui/button";
import { PlantillaSugerida } from "./plantilla-sugerida";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  HORAS_DE_ENVIO,
  MAX_SEMANAS,
  MAX_TEXTO,
  MIN_SEMANAS,
  PLANTILLA_SUGERIDA,
  armarTexto,
  type ConfigVuelve,
  type EnvioVuelveDto,
} from "@/lib/vuelve";

/**
 * Barbería — «Vuelve por tu corte», en Ajustes → Plantillas → Avisos
 * automáticos. A las cuántas semanas de su último corte se le escribe al cliente, qué se le dice, con qué
 * plantilla si la ventana de 24 h está cerrada, y los últimos avisos.
 */

type Plantilla = { id: string; name: string; language: string; body: string; variables: number };
type Datos = { config: ConfigVuelve; plantillas: Plantilla[]; envios: EnvioVuelveDto[]; puedeEditar: boolean };

const ESTADO: Record<EnvioVuelveDto["estado"], { texto: string; clase: string }> = {
  enviado: { texto: "Enviado", clase: "bg-success-tint text-success-text" },
  omitido: { texto: "No se mandó", clase: "bg-warning-tint text-warning-text" },
  fallido: { texto: "Falló", clase: "bg-danger-tint text-danger-text" },
  enviando: { texto: "Enviando", clase: "bg-brand-tint text-brand-text" },
};

export function VuelveCard() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [config, setConfig] = useState<ConfigVuelve | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const cargar = useCallback(async () => {
    const res = await fetch("/api/settings/vuelve").catch(() => null);
    if (!res?.ok) return;
    const d = (await res.json()) as Datos;
    setDatos(d);
    setConfig(d.config);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (!datos || !config) return null;
  const editable = datos.puedeEditar;
  const plantilla = datos.plantillas.find((p) => p.id === config.plantillaId) ?? null;

  function cambiar(parcial: Partial<ConfigVuelve>) {
    setConfig((c) => (c ? { ...c, ...parcial } : c));
    setAviso(null);
  }

  function elegirPlantilla(id: string) {
    const p = datos!.plantillas.find((x) => x.id === id);
    const base = ["{nombre}", "{semanas}", "{barbero}", "{servicio}"];
    cambiar({
      plantillaId: p ? p.id : null,
      variables: p ? Array.from({ length: p.variables }, (_, i) => config!.variables[i] ?? base[i] ?? "{nombre}") : config!.variables,
    });
  }

  async function guardar() {
    setGuardando(true);
    setAviso(null);
    const res = await fetch("/api/settings/vuelve", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(config),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) {
      const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      return setAviso({ ok: false, texto: d?.error?.message ?? "No se pudo guardar" });
    }
    setAviso({ ok: true, texto: "Guardado" });
    void cargar();
  }

  return (
    <Card className="max-w-2xl" data-vuelve>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Scissors className="h-4 w-4 text-primary" aria-hidden /> Vuelve por tu corte
            </CardTitle>
            <CardDescription>
              Cuando le toca su siguiente corte, le escribimos al cliente para que aparte lugar. Cada
              cliente tiene su tiempo: lo que él dijo (cabello o barba, en su ficha); si no, cada
              cuánto viene (con 3 visitas o más); si no, las semanas de abajo. No a quien ya tiene
              cita apartada. Solo cuentan las citas marcadas como realizadas. Los avisos salen a las{" "}
              {HORAS_DE_ENVIO.map((h) => `${h}:00`).join(" y a las ")}.
            </CardDescription>
          </div>
          <Switch
            checked={config.activo}
            onCheckedChange={(v) => cambiar({ activo: v })}
            label="Mandar «Vuelve por tu corte»"
            disabled={!editable}
          />
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="vuelve-semanas">Si no sabemos su tiempo, escribirle a las</Label>
          <Input
            id="vuelve-semanas"
            type="number"
            min={MIN_SEMANAS}
            max={MAX_SEMANAS}
            value={config.semanas}
            disabled={!editable}
            onChange={(e) => cambiar({ semanas: Math.max(MIN_SEMANAS, Math.min(MAX_SEMANAS, Number(e.target.value) || MIN_SEMANAS)) })}
            className="w-20"
          />
          <span className="text-sm text-muted-foreground">semanas de su último corte</span>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="vuelve-texto">Mensaje (si el cliente te escribió en las últimas 24 h)</Label>
          <Textarea
            id="vuelve-texto"
            rows={3}
            maxLength={MAX_TEXTO}
            value={config.texto}
            disabled={!editable}
            onChange={(e) => cambiar({ texto: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Usa <code>{"{nombre}"}</code>, <code>{"{semanas}"}</code>, <code>{"{barbero}"}</code> («con
            Toño») y <code>{"{servicio}"}</code> («de Corte»).
          </p>
          <div className="rounded-md bg-subtle p-2 text-sm">
            <span className="text-xs text-muted-foreground">Así se ve: </span>
            {armarTexto(config.texto, { nombre: "Luis", semanas: config.semanas, barbero: "Toño", servicio: "Corte" })}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="vuelve-plantilla">Plantilla (si pasaron más de 24 h, lo normal)</Label>
          <select
            id="vuelve-plantilla"
            value={config.plantillaId ?? ""}
            disabled={!editable}
            onChange={(e) => elegirPlantilla(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">Sin plantilla: no se manda</option>
            {datos.plantillas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.language})
              </option>
            ))}
          </select>
          {plantilla &&
            config.variables.map((v, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-12 font-mono text-xs text-muted-foreground">{`{{${i + 1}}}`}</span>
                <Input
                  value={v}
                  disabled={!editable}
                  aria-label={`Valor de la variable ${i + 1}`}
                  onChange={(e) =>
                    cambiar({ variables: config.variables.map((x, j) => (j === i ? e.target.value : x)) })
                  }
                />
              </div>
            ))}
          <p className="text-xs text-muted-foreground">
            Como casi siempre pasaron más de 24 h desde su último mensaje, WhatsApp solo deja mandar
            una plantilla aprobada.{" "}
            <SoloAdministracion fallback="Quien te da soporte prepara la plantilla con este texto. Elígela aquí cuando Meta la apruebe:">
              Crea una en{" "}
              <Link href="/settings/templates" className="font-medium text-brand-text underline underline-offset-2">
                Plantillas
              </Link>{" "}
              (categoría Marketing) con este texto, y elígela aquí cuando Meta la apruebe:
            </SoloAdministracion>
          </p>
          <PlantillaSugerida
            nombre="vuelve_por_tu_corte"
            categoria="MARKETING"
            cuerpo={PLANTILLA_SUGERIDA}
            ejemplos={["Luis", "4"]}
            puedeEditar={editable}
          />
          <p className="text-xs text-muted-foreground">
            {"{{1}}"} es el nombre y {"{{2}}"} las semanas. Cada plantilla de Marketing se cobra
            (la ves en el contador de mensajes).
          </p>
        </div>

        {editable && (
          <div className="flex items-center gap-3">
            <Button onClick={() => void guardar()} disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
            {aviso && (
              <span role="status" className={cn("text-sm", aviso.ok ? "text-success-text" : "text-danger-text")}>
                {aviso.texto}
              </span>
            )}
          </div>
        )}

        <div className="space-y-2 border-t pt-4">
          <Label>Últimos avisos</Label>
          {datos.envios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no sale ninguno.</p>
          ) : (
            <ul className="divide-y text-sm">
              {datos.envios.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", ESTADO[e.estado].clase)}>
                    {ESTADO[e.estado].texto}
                  </span>
                  <span className="font-medium">{e.contacto || "Cliente"}</span>
                  <span className="text-muted-foreground">
                    último corte {new Date(e.corte).toLocaleDateString("es-MX", { dateStyle: "medium" })}
                  </span>
                  {e.detalle && <span className="w-full text-xs text-muted-foreground">{e.detalle}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
