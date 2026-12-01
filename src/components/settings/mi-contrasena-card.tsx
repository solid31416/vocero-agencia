"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const MINIMO = 8;

/**
 * Barbería — cada quien cambia su propia contraseña, sin pedírsela a nadie.
 * Pide la actual, y al cambiarla se cierran sus sesiones en otros equipos.
 */
export function MiContrasenaCard() {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [otraVez, setOtraVez] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (nueva !== otraVez) {
      setAviso({ ok: false, texto: "Las dos contraseñas nuevas no son iguales" });
      return;
    }
    setGuardando(true);
    setAviso(null);
    const res = await authClient
      .changePassword({ currentPassword: actual, newPassword: nueva, revokeOtherSessions: true })
      .catch(() => null);
    setGuardando(false);
    if (!res || res.error) {
      setAviso({
        ok: false,
        texto:
          res?.error?.status === 429
            ? "Demasiados intentos; espera unos minutos"
            : res?.error?.code === "INVALID_PASSWORD"
              ? "La contraseña actual no es correcta"
              : "No se pudo cambiar la contraseña. Inténtalo otra vez.",
      });
      return;
    }
    setActual("");
    setNueva("");
    setOtraVez("");
    setAviso({ ok: true, texto: "Contraseña cambiada" });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Mi contraseña</CardTitle>
        <CardDescription>
          Solo cambia la tuya. Se cerrará tu sesión en los demás equipos; en este sigues dentro.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={guardar} className="max-w-sm space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="clave-actual">Contraseña actual</Label>
            <Input
              id="clave-actual"
              type="password"
              autoComplete="current-password"
              required
              value={actual}
              onChange={(e) => setActual(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="clave-nueva">Contraseña nueva (mínimo {MINIMO} caracteres)</Label>
            <Input
              id="clave-nueva"
              type="password"
              autoComplete="new-password"
              required
              minLength={MINIMO}
              maxLength={128}
              value={nueva}
              onChange={(e) => setNueva(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="clave-otra-vez">Escríbela otra vez</Label>
            <Input
              id="clave-otra-vez"
              type="password"
              autoComplete="new-password"
              required
              minLength={MINIMO}
              maxLength={128}
              value={otraVez}
              onChange={(e) => setOtraVez(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={guardando}>
              {guardando ? "Cambiando…" : "Cambiar contraseña"}
            </Button>
            {aviso && (
              <span role="status" className={cn("text-sm", aviso.ok ? "text-success-text" : "text-danger-text")}>
                {aviso.texto}
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
