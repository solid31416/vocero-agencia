import { notFound, redirect } from "next/navigation";
import { canConfigure, esPowerUser } from "@/lib/auth/roles";
import { getSessionOrNull, type SessionContext } from "@/lib/auth/session";

/**
 * Barbería — la puerta de las PÁGINAS (las rutas usan `withPowerUser` y
 * `withAdmin`). A quien no le toca, la pantalla no existe (404), aunque
 * escriba la dirección a mano.
 */
async function soloSi(puede: (role: string) => boolean): Promise<SessionContext> {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!puede(session.role)) notFound();
  return session;
}

/** Lo técnico: IA, agente, canales, plantillas, anuncios y API. */
export const soloPowerUser = () => soloSi(esPowerUser);

/** Lo del negocio: también su administrador, no el equipo. */
export const soloAdministracion = () => soloSi(canConfigure);
