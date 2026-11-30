import { apiError } from "@/lib/api";
import type { Motivo, Resultado } from "@/server/barberia/cuentas";

const ERRORES: Record<Motivo, [number, string, string]> = {
  no_encontrada: [404, "not_found", "Esa cuenta ya no existe"],
  sin_permiso: [403, "forbidden", "No puedes hacer ese cambio en esta cuenta"],
  sin_contrasena: [409, "conflict", "Esta cuenta no entra con contraseña"],
};

export function respuestaDeCuenta(r: Resultado): Response {
  return r.ok ? Response.json({ ok: true }) : apiError(...ERRORES[r.motivo]);
}
