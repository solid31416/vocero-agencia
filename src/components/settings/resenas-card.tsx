"use client";

import { useCallback, useEffect, useState } from "react";
import { Star } from "lucide-react";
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
  armarTexto,
  CALIFICACION_BAJA,
  MAX_DIAS_ENTRE,
  MAX_TEXTO,
  MIN_DIAS_ENTRE,
  PLANTILLA_SUGERIDA,
  type ConfigResenas,
  type EnvioResenaDto,
  type ResumenResenas,
} from "@/lib/resenas";
import { HORAS_DE_ENVIO } from "@/lib/vuelve";
import { GRATIS_SERVICIO, TARIFAS_MX } from "@/lib/contador-mensajes";

/** Precio de Meta en pesos, p. ej. «$0.73». */
const pesos = (n: number) => `$${n.toFixed(2)}`;

/**
 * Barbería — «Califícanos», en Ajustes → Plantillas → Avisos automáticos.
 * Después de cada cita marcada como «Asistió», se le pregunta al cliente del
 * 1 al 5 y a todos les llega el enlace para dejar su reseña en Google.
 */

type Plantilla = { id: string; name: string; language: string; body: string; variables: number };
type Datos = {
  config: ConfigResenas;
  plantillas: Plantilla[];
  envios: EnvioResenaDto[];
  resumen: ResumenResenas;
  puedeEditar: boolean;
};

const ESTADO: Record<EnvioResenaDto["estado"], { texto: string; clase: string }> = {
  enviado: { texto: "Preguntado", clase: "bg-brand-tint text-brand-text" },
  omitido: { texto: "No se mandó", clase: "bg-warning-tint text-warning-text" },
  fallido: { texto: "Falló", clase: "bg-danger-tint text-danger-text" },
  enviando: { texto: "Enviando", clase: "bg-brand-tint text-brand-text" },
};

const EJEMPLO = { nombre: "Luis", barbero: "Toño", servicio: "Corte", enlace: "https://g.page/r/…/review" };

export function ResenasCard() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [config, setConfig] = useState<ConfigResenas | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const cargar = useCallback(async () => {
    const res = await fetch("/api/settings/resenas").catch(() => null);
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
  const r = datos.resumen;

  function cambiar(parcial: Partial<ConfigResenas>) {
    setConfig((c) => (c ? { ...c, ...parcial } : c));
    setAviso(null);
  }

  function elegirPlantilla(id: string) {
    const p = datos!.plantillas.find((x) => x.id === id);
    const base = ["{nombre}", "{barbero}", "{servicio}"];
    cambiar({
      plantillaId: p ? p.id : null,
      variables: p ? Array.from({ length: p.variables }, (_, i) => config!.variables[i] ?? base[i] ?? "{nombre}") : config!.variables,
    });
  }

  async function guardar() {
    setGuardando(true);
    setAviso(null);
    const res = await fetch("/api/settings/resenas", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...config, enlace: config!.enlace?.trim() || null, telefonoDueno: config!.telefonoDueno?.trim() || null }),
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
    <Card className="max-w-2xl" data-resenas>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Star className="h-4 w-4 text-primary" aria-hidden /> Califícanos (reseñas en Google)
            </CardTitle>
            <CardDescription>
              Después de cada cita marcada como «Asistió», le preguntamos al cliente del 1 al 5. Conteste
              lo que conteste, le llega tu enlace para dejar la reseña en Google (Google prohíbe pedírsela
              solo a los contentos). Si califica {CALIFICACION_BAJA} o menos, te avisamos para que lo
              atiendas. Sale a las {HORAS_DE_ENVIO.map((h) => `${h}:00`).join(" o a las ")}, hasta 3 días
              después de la cita.
            </CardDescription>
          </div>
          <Switch
            checked={config.activo}
            onCheckedChange={(v) => cambiar({ activo: v })}
            label="Pedir calificación"
            disabled={!editable}
          />
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-resumen-resenas>
          {[
            { t: "Preguntadas", v: r.preguntadas },
            { t: "Contestaron", v: r.contestadas },
            { t: "Promedio", v: r.promedio === null ? "—" : `⭐ ${r.promedio}` },
            { t: "Bajas", v: r.bajas },
          ].map((x) => (
            <div key={x.t} className="rounded-md border px-3 py-2">
              <p className="text-[11px] text-muted-foreground">{x.t}</p>
              <p className="text-lg font-semibold">{x.v}</p>
            </div>
          ))}
          <p className="col-span-full text-xs text-muted-foreground">Últimos 90 días.</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="resenas-enlace">Tu enlace de reseñas de Google</Label>
          <Input
            id="resenas-enlace"
            type="url"
            placeholder="https://g.page/r/…/review"
            value={config.enlace ?? ""}
            disabled={!editable}
            onChange={(e) => cambiar({ enlace: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            En tu Perfil de Empresa de Google (busca tu barbería en Google, ya con tu cuenta), toca
            «Pedir reseñas» y copia el enlace.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="resenas-pregunta">La pregunta (si la ventana de 24 h está abierta)</Label>
          <Textarea
            id="resenas-pregunta"
            rows={2}
            maxLength={MAX_TEXTO}
            value={config.textoPregunta}
            disabled={!editable}
            onChange={(e) => cambiar({ textoPregunta: e.target.value })}
          />
          <div className="rounded-md bg-subtle p-2 text-sm">
            <span className="text-xs text-muted-foreground">Así se ve: </span>
            {armarTexto(config.textoPregunta, EJEMPLO)}
            <span className="mt-1 block text-xs text-muted-foreground">
              Con un botón «Calificar» que abre las opciones ⭐ 5 a ⭐ 1.
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="resenas-bueno">Respuesta si califica 3, 4 o 5</Label>
          <Textarea
            id="resenas-bueno"
            rows={2}
            maxLength={MAX_TEXTO}
            value={config.textoBueno}
            disabled={!editable}
            onChange={(e) => cambiar({ textoBueno: e.target.value })}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="resenas-bajo">Respuesta si califica 1 o 2</Label>
          <Textarea
            id="resenas-bajo"
            rows={3}
            maxLength={MAX_TEXTO}
            value={config.textoBajo}
            disabled={!editable}
            onChange={(e) => cambiar({ textoBajo: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Usa <code>{"{nombre}"}</code>, <code>{"{barbero}"}</code> («con Toño») y{" "}
            <code>{"{enlace}"}</code> (tu enlace de Google; las dos respuestas deben llevarlo).
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="resenas-dueno">Avisarme por WhatsApp si alguien califica bajo (opcional)</Label>
          <Input
            id="resenas-dueno"
            inputMode="tel"
            placeholder="Tu teléfono, p. ej. 81 1234 5678"
            value={config.telefonoDueno ?? ""}
            disabled={!editable}
            onChange={(e) => cambiar({ telefonoDueno: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            Te llega solo si ese teléfono le escribió al número de la barbería en las últimas 24 h. Si
            no, lo ves aquí abajo y en la nota de la cita.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="resenas-dias">A un mismo cliente, máximo una vez cada</Label>
          <Input
            id="resenas-dias"
            type="number"
            min={MIN_DIAS_ENTRE}
            max={MAX_DIAS_ENTRE}
            value={config.diasEntre}
            disabled={!editable}
            onChange={(e) =>
              cambiar({ diasEntre: Math.max(MIN_DIAS_ENTRE, Math.min(MAX_DIAS_ENTRE, Number(e.target.value) || MIN_DIAS_ENTRE)) })
            }
            className="w-20"
          />
          <span className="text-sm text-muted-foreground">días</span>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="resenas-plantilla">Plantilla (si la ventana de 24 h está cerrada)</Label>
          <select
            id="resenas-plantilla"
            value={config.plantillaId ?? ""}
            disabled={!editable}
            onChange={(e) => elegirPlantilla(e.target.value)}
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">Sin plantilla: solo se pregunta con la ventana abierta</option>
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
            Si el cliente contestó el recordatorio de su cita, la ventana suele seguir abierta y la
            pregunta cuenta como respuesta normal: gratis hasta {GRATIS_SERVICIO.toLocaleString("es-MX")} al
            mes por número, y después {pesos(TARIFAS_MX.service)} cada una. Pon un recordatorio unas 2 horas
            antes de la cita para que eso pase más seguido. Para los demás hace falta una plantilla
            aprobada, que Meta cobra siempre (una de Marketing, {pesos(TARIFAS_MX.marketing)} cada una).{" "}
            <SoloAdministracion fallback="Quien te da soporte prepara la plantilla con este texto:">
              Crea una en{" "}
              <Link href="/settings/templates" className="font-medium text-brand-text underline underline-offset-2">
                Plantillas
              </Link>{" "}
              con este texto, y elígela aquí cuando Meta la apruebe:
            </SoloAdministracion>
          </p>
          <PlantillaSugerida
            nombre="calificanos"
            categoria="MARKETING"
            cuerpo={PLANTILLA_SUGERIDA}
            ejemplos={["Luis"]}
            puedeEditar={editable}
          />
          <p className="text-xs text-muted-foreground">{"{{1}}"} es el nombre. El cliente contesta con un número.</p>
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
          <Label>Últimas calificaciones</Label>
          {datos.envios.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no se le pregunta a nadie.</p>
          ) : (
            <ul className="divide-y text-sm">
              {datos.envios.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  {e.calificacion !== null ? (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-medium",
                        e.calificacion <= CALIFICACION_BAJA ? "bg-danger-tint text-danger-text" : "bg-success-tint text-success-text"
                      )}
                    >
                      ⭐ {e.calificacion} de 5
                    </span>
                  ) : (
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", ESTADO[e.estado].clase)}>
                      {ESTADO[e.estado].texto}
                    </span>
                  )}
                  <span className="font-medium">{e.contacto || "Cliente"}</span>
                  <span className="text-muted-foreground">
                    cita del {new Date(e.cita).toLocaleDateString("es-MX", { dateStyle: "medium" })}
                  </span>
                  {e.detalle && e.estado !== "enviado" && (
                    <span className="w-full text-xs text-muted-foreground">{e.detalle}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
