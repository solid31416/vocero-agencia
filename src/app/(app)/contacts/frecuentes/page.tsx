import { notFound } from "next/navigation";
import { FrecuentesClient } from "@/components/frecuentes/frecuentes-client";
import { frecuentesEnabled } from "@/server/frecuentes/flag";

export const dynamic = "force-dynamic";

export default function FrecuentesPage() {
  // Sin la bandera (CLIENTES_FRECUENTES) esta pantalla no existe en esta instancia.
  if (!frecuentesEnabled()) notFound();
  return <FrecuentesClient />;
}
