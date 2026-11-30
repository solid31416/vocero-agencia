"use client";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  datosLocalSchema,
  ETIQUETA_PAGO,
  FORMAS_PAGO,
  MAX_LOCAL,
  type DatosLocal,
  type FormaPago,
} from "@/lib/datos-local";

/** El primer problema en palabras del dueño, o null si se puede guardar. */
export function problemaDeLocal(datos: DatosLocal): string | null {
  const r = datosLocalSchema.safeParse(datos);
  return r.success ? null : (r.error.issues[0]?.message ?? "Revisa los datos");
}

/**
 * Barbería — los campos de los datos del local. Los comparten el asistente de
 * arranque y Ajustes → Datos del local, para que pidan exactamente lo mismo.
 */
export function CamposLocal({
  datos,
  onChange,
  disabled = false,
}: {
  datos: DatosLocal;
  onChange: (datos: DatosLocal) => void;
  disabled?: boolean;
}) {
  const poner = <K extends keyof DatosLocal>(campo: K, valor: DatosLocal[K]) => onChange({ ...datos, [campo]: valor });
  const alternar = (f: FormaPago) =>
    poner(
      "formasPago",
      datos.formasPago.includes(f) ? datos.formasPago.filter((x) => x !== f) : [...datos.formasPago, f]
    );

  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="local-direccion">Dirección y referencias</Label>
        <Textarea
          id="local-direccion"
          maxLength={MAX_LOCAL.direccion}
          placeholder="Ej. Calle, número y colonia. Frente al parque."
          value={datos.direccion}
          onChange={(e) => poner("direccion", e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="local-mapa">Link de Google Maps</Label>
        <Input
          id="local-mapa"
          inputMode="url"
          maxLength={MAX_LOCAL.mapa}
          placeholder="https://maps.app.goo.gl/…"
          value={datos.mapa}
          onChange={(e) => poner("mapa", e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <p id="local-pagos" className="text-sm font-medium">
          Formas de pago
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby="local-pagos">
          {FORMAS_PAGO.map((f) => {
            const elegida = datos.formasPago.includes(f);
            return (
              <button
                key={f}
                type="button"
                aria-pressed={elegida}
                data-forma-pago={f}
                onClick={() => alternar(f)}
                className={cn(
                  "rounded-md border px-3 py-2 text-sm",
                  elegida ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent"
                )}
              >
                {ETIQUETA_PAGO[f]}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Marca todas las que aceptas: el agente dirá que son las únicas.</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="local-estacionamiento">Estacionamiento</Label>
        <Input
          id="local-estacionamiento"
          maxLength={MAX_LOCAL.estacionamiento}
          placeholder="Ej. Hay lugar en la calle, gratis."
          value={datos.estacionamiento}
          onChange={(e) => poner("estacionamiento", e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="local-reglas">Llegadas tarde y cancelaciones</Label>
        <Textarea
          id="local-reglas"
          maxLength={MAX_LOCAL.reglas}
          placeholder="Ej. Esperamos 10 minutos. Para cancelar, avisa con 2 horas."
          value={datos.reglas}
          onChange={(e) => poner("reglas", e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="local-otros">Algo más que te pregunten seguido</Label>
        <Textarea
          id="local-otros"
          maxLength={MAX_LOCAL.otros}
          placeholder="Ej. Atendemos a niños desde 3 años."
          value={datos.otros}
          onChange={(e) => poner("otros", e.target.value)}
        />
      </div>
    </fieldset>
  );
}
