"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { etiquetaRol } from "@/lib/auth/roles";
import { contrasenaTemporal } from "@/lib/contrasena-temporal";

type Cuenta = { id: string; role: string; name: string; email: string };

/**
 * Barbería — administrar una cuenta que ya existe: cambiar el tipo, poner una
 * contraseña nueva o borrarla. Restablecer y borrar piden confirmación; el
 * tipo se guarda con su botón, no al elegirlo.
 */
export function CuentaAcciones({
  cuenta,
  puedeCambiarTipo,
  onCambio,
}: {
  cuenta: Cuenta;
  puedeCambiarTipo: boolean;
  onCambio: () => void;
}) {
  const [role, setRole] = useState(cuenta.role);
  const [confirmar, setConfirmar] = useState<"contrasena" | "borrar" | null>(null);
  const [nueva, setNueva] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Manda el cambio; devuelve si se hizo. */
  async function enviar(ruta: string, method: string, cuerpo?: unknown): Promise<boolean> {
    setOcupado(true);
    setError(null);
    const res = await fetch(`/api/settings/team/${cuenta.id}${ruta}`, {
      method,
      ...(cuerpo
        ? { headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) }
        : {}),
    }).catch(() => null);
    setOcupado(false);
    if (res?.ok) return true;
    const data = (await res?.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    setError(
      data?.error?.message ?? "No hubo respuesta y no sabemos si el cambio se hizo. Inténtalo otra vez."
    );
    return false;
  }

  function pedir(que: "contrasena" | "borrar") {
    setError(null);
    setNueva(null);
    setConfirmar(que);
  }

  async function guardarTipo() {
    if (await enviar("", "PATCH", { role })) onCambio();
  }

  async function restablecer() {
    const password = contrasenaTemporal();
    if (!(await enviar("/password", "PUT", { password }))) return;
    setNueva(password);
    setConfirmar(null);
  }

  async function borrar() {
    if (await enviar("", "DELETE")) onCambio();
  }

  return (
    <div className="space-y-3 border-t px-4 py-3">
      {puedeCambiarTipo && (
        <div className="space-y-1.5">
          <Label htmlFor={`tipo-${cuenta.id}`}>Tipo de cuenta</Label>
          <div className="flex flex-wrap gap-2">
            <select
              id={`tipo-${cuenta.id}`}
              value={role}
              disabled={ocupado}
              onChange={(e) => setRole(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm md:max-w-64"
            >
              <option value="member">{etiquetaRol("member")}</option>
              <option value="admin">{etiquetaRol("admin")}</option>
            </select>
            <Button
              variant="outline"
              disabled={ocupado || role === cuenta.role}
              onClick={() => void guardarTipo()}
            >
              Guardar tipo
            </Button>
          </div>
        </div>
      )}

      {confirmar === null && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => pedir("contrasena")}>
            Restablecer contraseña
          </Button>
          <Button variant="outline" size="sm" disabled={ocupado} onClick={() => pedir("borrar")}>
            Borrar cuenta
          </Button>
        </div>
      )}

      {confirmar !== null && (
        <div className="rounded-md border bg-subtle p-3 text-sm">
          <p className="font-medium">
            {confirmar === "borrar"
              ? `¿Borrar la cuenta de ${cuenta.name}?`
              : `¿Poner una contraseña nueva a ${cuenta.name}?`}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {confirmar === "borrar"
              ? "Pierde el acceso enseguida. Las citas, los cobros y las conversaciones se quedan; sus notas también, sin su nombre. No se puede deshacer."
              : "La contraseña actual dejará de servir y se cerrará su sesión en todos sus dispositivos. Te mostraremos la nueva una sola vez."}
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => setConfirmar(null)}>
              Cancelar
            </Button>
            {confirmar === "borrar" ? (
              <Button variant="destructive" size="sm" disabled={ocupado} onClick={() => void borrar()}>
                {ocupado ? "Borrando…" : "Borrar cuenta"}
              </Button>
            ) : (
              <Button size="sm" disabled={ocupado} onClick={() => void restablecer()}>
                {ocupado ? "Cambiando…" : "Poner contraseña nueva"}
              </Button>
            )}
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {nueva && (
        <div className="rounded-md border border-success-soft bg-success-tint p-3 text-sm">
          <p className="font-medium text-success-text">Contraseña cambiada ✓</p>
          <p className="mt-1 break-words text-success-text opacity-90">
            Comparte estos datos ahora (no se volverán a mostrar):
            <br />
            <code>{cuenta.email}</code> · contraseña <code>{nueva}</code>
          </p>
        </div>
      )}
    </div>
  );
}
