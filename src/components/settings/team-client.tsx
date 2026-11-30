"use client";

import { useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { ContactAvatar } from "@/components/avatar";
import { CuentaAcciones } from "@/components/settings/cuenta-acciones";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { esPowerUser, etiquetaRol } from "@/lib/auth/roles";
import { contrasenaTemporal } from "@/lib/contrasena-temporal";

type Member = {
  id: string;
  role: string;
  name: string;
  email: string;
  createdAt: string;
  /** Si quien mira puede cambiarla, restablecerla o borrarla. */
  administrable?: boolean;
};

export function TeamClient() {
  const [members, setMembers] = useState<Member[]>([]);
  // Qué tipos de cuenta puede crear quien mira: lo decide el servidor.
  const [puedeCrear, setPuedeCrear] = useState<string[]>([]);
  /** La cuenta que se está administrando (una a la vez). */
  const [abierta, setAbierta] = useState<string | null>(null);
  const [role, setRole] = useState("member");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [tempPassword, setTempPassword] = useState("");
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/settings/team").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { members: Member[]; puedeCrear?: string[] };
    setMembers(data.members);
    setPuedeCrear(data.puedeCrear ?? []);
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function create() {
    setSaving(true);
    setError(null);
    setCreated(null);
    const res = await fetch("/api/settings/team", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, email, password: tempPassword, role }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo crear la cuenta");
      return;
    }
    setCreated({ email, password: tempPassword });
    setRole("member");
    setName("");
    setEmail("");
    setTempPassword("");
    void refetch();
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Crear cuenta</CardTitle>
          <CardDescription>
            Sin correos ni invitaciones: comparte tú mismo la contraseña
            temporal con esa persona (se muestra UNA sola vez).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="team-name">Nombre</Label>
              <Input
                id="team-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="team-email">Correo</Label>
              <Input
                id="team-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          {puedeCrear.includes("admin") && (
            <div className="space-y-1.5">
              <Label htmlFor="team-role">Tipo de cuenta</Label>
              <select
                id="team-role"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="block h-9 w-full rounded-md border border-input bg-background px-2 text-sm md:w-64"
              >
                <option value="member">{etiquetaRol("member")}</option>
                <option value="admin">{etiquetaRol("admin")}</option>
              </select>
              <p className="text-xs text-muted-foreground">
                {role === "admin"
                  ? "Para el dueño de la barbería: maneja su negocio, sin ver la IA, el agente ni la conexión de WhatsApp."
                  : "Para quien atiende: conversaciones, citas y cobros."}
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="team-password">Contraseña temporal</Label>
            <div className="flex gap-2">
              <Input
                id="team-password"
                value={tempPassword}
                onChange={(e) => setTempPassword(e.target.value)}
                placeholder="mínimo 8 caracteres"
              />
              <Button variant="outline" onClick={() => setTempPassword(contrasenaTemporal())}>
                Generar
              </Button>
            </div>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {created && (
            <div className="rounded-md border border-success-soft bg-success-tint p-3 text-sm">
              <p className="font-medium text-success-text">Cuenta creada ✓</p>
              <p className="mt-1 text-success-text opacity-90">
                Comparte estos datos ahora (no se volverán a mostrar):
                <br />
                <code>{created.email}</code> · contraseña{" "}
                <code>{created.password}</code>
              </p>
            </div>
          )}
          <Button
            disabled={
              saving || !name.trim() || !email.trim() || tempPassword.length < 8
            }
            onClick={() => void create()}
          >
            <UserPlus className="h-4 w-4" />
            {saving ? "Creando…" : "Crear cuenta"}
          </Button>
        </CardContent>
      </Card>

      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Miembros
        </p>
        {members.map((m) => (
          <div key={m.id} className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3">
              <ContactAvatar name={m.name} seed={m.id} size="sm" />
              <div className="min-w-40 flex-1">
                <p className="truncate text-sm font-medium">{m.name}</p>
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
              </div>
              <Badge variant={esPowerUser(m.role) ? "default" : "secondary"}>
                {etiquetaRol(m.role)}
              </Badge>
              {m.administrable && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={abierta === m.id}
                  aria-label={`Administrar la cuenta de ${m.name}`}
                  onClick={() => setAbierta(abierta === m.id ? null : m.id)}
                >
                  {abierta === m.id ? "Cerrar" : "Administrar"}
                </Button>
              )}
            </div>
            {m.administrable && abierta === m.id && (
              <CuentaAcciones
                cuenta={m}
                puedeCambiarTipo={puedeCrear.includes("admin")}
                onCambio={() => void refetch()}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
