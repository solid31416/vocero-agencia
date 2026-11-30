import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { onboardingStatus, type OnboardingStatus } from "@/server/onboarding/status";

/**
 * Barbería — el paso «WhatsApp y agente» del asistente de arranque: lo que
 * falta para que el agente conteste y agende solo. No detiene el arranque:
 * sin esto la barbería ya agenda a mano y cobra.
 *
 * Cada renglón sale de `onboardingStatus`, la misma fuente que ya verifica la
 * IA, el número y el servicio del agente. Lo único propio es exigir
 * instrucciones: con puro conocimiento, el agente no sabría ser la recepción.
 */

export type ClaveConexion = "ia" | "agente" | "whatsapp";

export type Conexion = {
  key: ClaveConexion;
  titulo: string;
  descripcion: string;
  listo: boolean;
  href: string;
  cta: string;
  /** Lo que está mal o falta, cuando no es lo obvio del renglón. */
  aviso: string | null;
};

export type EstadoConexiones = {
  pasos: Conexion[];
  /** El agente no tiene nada escrito: se ofrece cargar su rol con un botón. */
  faltaRol: boolean;
  encendido: boolean;
  /** Todo listo y apagado: aparece el botón para encenderlo. */
  puedeEncender: boolean;
  /** Con IA, rol y servicio ya se puede probar en el Laboratorio, sin WhatsApp. */
  puedeProbar: boolean;
  completo: boolean;
};

export type PerfilAgente = { instructions: string | null; escalationRules: string | null };

/** Pura: de los pasos verificados a lo que ve el dueño. */
export function conexionesDesde(
  status: OnboardingStatus,
  perfil: PerfilAgente | undefined
): EstadoConexiones {
  const paso = (key: OnboardingStatus["steps"][number]["key"]) => status.steps.find((s) => s.key === key);
  const listo = (key: OnboardingStatus["steps"][number]["key"]) => paso(key)?.status === "ready";

  const conInstrucciones = Boolean(perfil?.instructions?.trim());
  const conReglas = Boolean(perfil?.escalationRules?.trim());
  const faltaRol = Boolean(perfil) && !conInstrucciones && !conReglas;
  const servicio = listo("brain");
  const agente = conInstrucciones && servicio;

  const pasos: Conexion[] = [
    {
      key: "ia",
      titulo: "Inteligencia artificial",
      descripcion: "Es la cuenta con la que piensa tu agente. Pega la llave, elige el modelo y toca «Probar conexión».",
      listo: listo("ai"),
      href: "/settings/ai",
      cta: "Configurar la IA",
      aviso: paso("ai")?.problem ?? null,
    },
    {
      key: "agente",
      titulo: "Agente de recepción",
      descripcion: "Contesta precios y horarios, y agenda con el barbero que elija el cliente.",
      listo: agente,
      href: "/agent",
      cta: "Revisar el agente",
      aviso: agente
        ? null
        : faltaRol
          ? "Todavía no sabe ser la recepción de tu barbería: cárgale su rol."
          : !conInstrucciones
            ? "Faltan sus instrucciones: escríbelas en Agente."
            : "El servicio del agente no responde. Avísale a quien te instaló el CRM.",
    },
    {
      key: "whatsapp",
      titulo: "WhatsApp",
      descripcion: "El número donde te escriben tus clientes. Mientras lo conectas, anota las citas a mano en Citas.",
      listo: listo("whatsapp"),
      href: "/settings/whatsapp",
      cta: "Conectar WhatsApp",
      aviso: paso("whatsapp")?.problem ?? null,
    },
  ];

  const todo = pasos.every((p) => p.listo);
  return {
    pasos,
    faltaRol,
    encendido: status.enabled,
    puedeEncender: todo && !status.enabled,
    puedeProbar: listo("ai") && agente,
    completo: todo && status.enabled,
  };
}

export async function estadoConexiones(organizationId: string): Promise<EstadoConexiones> {
  const [status, [perfil]] = await Promise.all([
    onboardingStatus(organizationId),
    getDb()
      .select({
        instructions: schema.agentProfile.instructions,
        escalationRules: schema.agentProfile.escalationRules,
      })
      .from(schema.agentProfile)
      .where(scoped(schema.agentProfile.organizationId, organizationId))
      .limit(1),
  ]);
  return conexionesDesde(status, perfil);
}
