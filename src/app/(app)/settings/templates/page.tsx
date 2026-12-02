import type { ReactNode } from "react";
import Link from "next/link";
import { soloAdministracion } from "@/lib/auth/paginas";
import { cn } from "@/lib/utils";
import { TemplatesClient } from "@/components/settings/templates-client";
import { RecordatoriosCard } from "@/components/settings/recordatorios-card";
import { VuelveCard } from "@/components/settings/vuelve-card";
import { ResenasCard } from "@/components/settings/resenas-card";
import { resenasEnabled } from "@/server/resenas/flag";
import { recordatoriosEnabled } from "@/server/recordatorios/flag";
import { vuelveEnabled } from "@/server/vuelve/flag";

export const dynamic = "force-dynamic";

const AVISOS = "avisos";

/**
 * Barbería — dos pestañas: las plantillas de Meta y los avisos automáticos
 * que las usan (recordatorios de cita y «Vuelve por tu corte»), cada uno con
 * su interruptor. Antes los avisos vivían en Ajustes → Horario.
 */
export default async function TemplatesSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ pestana?: string }>;
}) {
  // Barbería — el administrador también (2026-12-02); el equipo, no.
  await soloAdministracion();
  const recordatorios = recordatoriosEnabled();
  const vuelve = vuelveEnabled();
  const resenas = resenasEnabled();
  const hayAvisos = recordatorios || vuelve || resenas;
  const enAvisos = hayAvisos && (await searchParams).pestana === AVISOS;

  return (
    <div className="space-y-4">
      {hayAvisos && (
        <nav role="tablist" aria-label="Plantillas" className="flex items-center gap-4 border-b">
          <Pestana href="/settings/templates" activa={!enAvisos}>
            Plantillas
          </Pestana>
          <Pestana href={`/settings/templates?pestana=${AVISOS}`} activa={enAvisos}>
            Avisos automáticos
          </Pestana>
        </nav>
      )}
      {enAvisos ? (
        <div className="max-w-3xl space-y-4">
          <p className="text-sm text-muted-foreground">
            Mensajes que el CRM manda solo, con una plantilla aprobada. Cada uno se prende o se
            apaga con su interruptor; apagados, no sale nada.
          </p>
          {recordatorios && <RecordatoriosCard />}
          {vuelve && <VuelveCard />}
          {resenas && <ResenasCard />}
        </div>
      ) : (
        <TemplatesClient />
      )}
    </div>
  );
}

function Pestana({
  href,
  activa,
  children,
}: {
  href: string;
  activa: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      role="tab"
      aria-selected={activa}
      className={cn(
        "-mb-px whitespace-nowrap border-b-2 py-2.5 text-[13px] font-semibold transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        activa ? "border-brand text-foreground" : "border-transparent text-text-3 hover:text-foreground"
      )}
    >
      {children}
    </Link>
  );
}
