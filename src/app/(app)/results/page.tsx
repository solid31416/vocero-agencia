import { redirect } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { todayInTz } from "@/lib/time/slots";
import { agendaEnabled } from "@/server/agenda/flag";
import { businessTimezone } from "@/server/analytics/period";
import { ResultsClient } from "@/components/results/results-client";
// Módulo de la agencia — contador de mensajes (CONTADOR_MENSAJES).
import Link from "next/link";
import { HandCoins, MessageSquare } from "lucide-react";
import { puedeVerComision } from "@/lib/comision";
import { leerVisibleAdmin } from "@/server/comision/store";
import { contadorEnabled } from "@/server/contador-mensajes/flag";

export const dynamic = "force-dynamic";

/**
 * 019 — Resultados. Siempre disponible: no depende de nada externo, así que no
 * lleva bandera (spec 019, D3).
 *
 * La zona y "hoy" se resuelven en el servidor y bajan como props: si los
 * pidiera el cliente, la pantalla pintaría un instante con el día equivocado,
 * y los atajos del rango no coincidirían con los del servidor.
 */
export default async function ResultsPage() {
  // El layout ya manda al login sin sesión; esto es por si la página se
  // resuelve primero.
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  const timezone = await businessTimezone(session.organizationId);
  // Barbería — la comisión: el power user siempre; el dueño, si se la encendieron.
  const verComision =
    agendaEnabled() && puedeVerComision(session.role, await leerVisibleAdmin(session.organizationId));
  return (
    <ResultsClient
      agenda={agendaEnabled()}
      today={todayInTz(new Date(), timezone)}
      timezone={timezone}
      accionExtra={
        <>
          {verComision && (
            <Link
              href="/results/comision"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-accent"
              data-ir-comision
            >
              <HandCoins className="h-4 w-4" aria-hidden /> Comisión por agendar
            </Link>
          )}
          {contadorEnabled() && (
            <Link
              href="/results/mensajes"
              className="inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-accent"
            >
              <MessageSquare className="h-4 w-4" aria-hidden /> Mensajes y costo de WhatsApp
            </Link>
          )}
        </>
      }
    />
  );
}
