import { redirect } from "next/navigation";
import { OnboardingClient } from "@/components/onboarding/onboarding-client";
import { getSessionOrNull } from "@/lib/auth/session";
import { canConfigure, esPowerUser } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { guideStatus } from "@/server/onboarding/guide";
import { AsistenteBarberia } from "@/components/onboarding/asistente-barberia";
import { getEnv } from "@/lib/env";
import { agendaEnabled } from "@/server/agenda/flag";
import { estadoArranque } from "@/server/barberia/arranque";
import { estadoConexiones } from "@/server/barberia/conexiones";
import { leerDatosLocal } from "@/server/barberia/local";
import { cajaEnabled } from "@/server/caja/flag";
import { reservasEnabled } from "@/server/reservas/flag";

export const dynamic = "force-dynamic";

/**
 * La guía se resuelve en el servidor en cada visita: el dueño va a Agente o
 * a WhatsApp, vuelve por el menú y ve su avance sin recargar nada a mano.
 */
export default async function OnboardingPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (!canConfigure(session.role)) redirect("/inbox");
  // Barbería: un solo asistente, de la marca al agente. La guía genérica de
  // abajo queda para las instancias sin agenda.
  if (agendaEnabled()) {
    const [estado, local, conexiones] = await Promise.all([
      estadoArranque(session.organizationId),
      leerDatosLocal(session.organizationId),
      // IA, agente y WhatsApp: al administrador ni se le pinta ni se le manda.
      esPowerUser(session.role) ? estadoConexiones(session.organizationId) : null,
    ]);
    const reservasUrl = reservasEnabled()
      ? `${getEnv().APP_BASE_URL.replace(/\/$/, "")}/reservar`
      : null;
    return (
      <div className="h-full overflow-y-auto">
        <AsistenteBarberia
          estado={estado}
          local={local}
          conexiones={conexiones}
          reservasUrl={reservasUrl}
          caja={cajaEnabled()}
        />
      </div>
    );
  }
  // La guía genérica es toda técnica.
  if (!esPowerUser(session.role)) redirect("/inbox");
  const [guide, [profile]] = await Promise.all([
    guideStatus(session.organizationId),
    getDb()
      .select({ name: schema.agentProfile.name })
      .from(schema.agentProfile)
      .where(scoped(schema.agentProfile.organizationId, session.organizationId))
      .limit(1),
  ]);
  return (
    <OnboardingClient guide={guide} agentName={profile?.name?.trim() || null} />
  );
}
