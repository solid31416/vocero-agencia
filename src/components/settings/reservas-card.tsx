"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, Link2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";

/**
 * Barbería — el link de la página de reservas, para ponerlo en Instagram,
 * Google, Facebook o el estado de WhatsApp.
 */
export function ReservasCard({ url }: { url: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sin portapapeles: el link sigue a la vista para copiarlo a mano */
    }
  }
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5" data-reservas-card>
      <div className="flex items-center gap-2">
        <Link2 className="h-5 w-5 text-muted-foreground" aria-hidden />
        <h2 className="font-semibold">Reservas en línea</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Tus clientes eligen servicio, barbero, día y hora sin escribirte. Las citas llegan a Citas como cualquier otra y
        ocupan el horario del barbero. Pon este link en tu Instagram, Google y estado de WhatsApp.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border bg-muted px-3 py-2 text-sm">{url}</code>
        <Button type="button" variant="outline" size="sm" onClick={() => void copiar()}>
          {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copiado ? "Copiado" : "Copiar"}
        </Button>
        <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
          <ExternalLink className="h-4 w-4" /> Abrir
        </a>
      </div>
    </section>
  );
}
