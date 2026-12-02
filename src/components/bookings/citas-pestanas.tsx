import Link from "next/link";
import { cn } from "@/lib/utils";
import { URL_POR_MARCAR } from "@/lib/por-marcar";

/**
 * Barbería — las pestañas de Citas: el calendario y «Por marcar» (las citas
 * que ya pasaron su hora y nadie marcó si el cliente asistió).
 */
export function CitasPestanas({ activa, porMarcar }: { activa: "calendario" | "por_marcar"; porMarcar: number }) {
  return (
    <nav role="tablist" aria-label="Citas" className="flex items-center gap-4 border-b px-4 sm:px-6">
      <Pestana href="/bookings" activa={activa === "calendario"}>
        Calendario
      </Pestana>
      <Pestana href={URL_POR_MARCAR} activa={activa === "por_marcar"}>
        Por marcar
        {porMarcar > 0 && (
          <span
            className="ml-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-warning-tint px-1.5 text-[10.5px] font-bold text-warning-text"
            aria-label={`${porMarcar} por marcar`}
          >
            {porMarcar > 99 ? "99+" : porMarcar}
          </span>
        )}
      </Pestana>
    </nav>
  );
}

function Pestana({ href, activa, children }: { href: string; activa: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      role="tab"
      aria-selected={activa}
      className={cn(
        "-mb-px inline-flex items-center border-b-2 py-2.5 text-sm font-medium transition-colors",
        activa ? "border-brand text-foreground" : "border-transparent text-text-3 hover:text-foreground"
      )}
    >
      {children}
    </Link>
  );
}
