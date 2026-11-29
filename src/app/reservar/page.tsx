import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReservarClient } from "@/components/reservas/reservar-client";
import { reservasEnabled } from "@/server/reservas/flag";
import { infoPublica, organizacion } from "@/server/reservas/servicio";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const org = reservasEnabled() ? await organizacion() : null;
  if (!org) return { title: "Reservar" };
  const { negocio } = await infoPublica(org);
  return { title: `Reserva tu cita — ${negocio.nombre}`, description: `Aparta tu corte en ${negocio.nombre} en un minuto.` };
}

/** Barbería — la página pública de reservas (RESERVAS_EN_LINEA). Sin sesión. */
export default async function ReservarPage() {
  if (!reservasEnabled()) notFound();
  const org = await organizacion();
  if (!org) notFound();
  return <ReservarClient info={await infoPublica(org)} />;
}
