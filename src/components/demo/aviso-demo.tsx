import { Sparkles } from "lucide-react";
import { canConfigure } from "@/lib/auth/roles";
import { asegurarSembrada } from "@/server/demo/control";
import { demoEnabled } from "@/server/demo/flag";
import { ReiniciarDemo } from "./reiniciar-demo";

/**
 * Barbería — la franja de la DEMO, en toda la app: deja claro que los datos son
 * de ejemplo y que se reinician solos. La primera vez llena la barbería.
 */
export async function AvisoDemo({ organizationId, role }: { organizationId: string; role: string | null | undefined }) {
  if (!demoEnabled()) return null;
  try {
    await asegurarSembrada(organizationId);
  } catch (err) {
    console.error("[demo] siembra:", err);
  }
  return (
    <div
      role="status"
      data-aviso-demo
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-brand-soft bg-brand-tint px-4 py-2 text-[13px]"
    >
      <Sparkles className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.7} />
      <span className="min-w-0 flex-1">
        Estás en la <strong>demo</strong>: una barbería de ejemplo con clientes, citas y cobros inventados. Mueve lo que
        quieras; los datos vuelven a su estado original cada madrugada.
      </span>
      {canConfigure(role) && <ReiniciarDemo />}
    </div>
  );
}
