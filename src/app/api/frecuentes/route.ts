import { withAuth } from "@/lib/api";
import { ordenar, totales, type FiltroFrecuentes } from "@/lib/frecuentes";
import { frecuentesEnabled } from "@/server/frecuentes/flag";
import { listaFrecuentes } from "@/server/frecuentes/servicio";

export const dynamic = "force-dynamic";

const FILTROS: FiltroFrecuentes[] = ["todos", "frecuentes", "pronto", "le_toca", "perdido", "nuevo"];

/**
 * Barbería — Clientes frecuentes (`?filtro=todos|frecuentes|pronto|le_toca|perdido|nuevo`):
 * cada cliente con sus visitas, su gasto, su barbero y si ya le toca volver.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!frecuentesEnabled()) return new Response(null, { status: 404 });
  const pedido = new URL(req.url).searchParams.get("filtro") as FiltroFrecuentes | null;
  const filtro = pedido && FILTROS.includes(pedido) ? pedido : "todos";
  const lista = await listaFrecuentes(session.organizationId);
  return Response.json({ filtro, totales: totales(lista), clientes: ordenar(lista, filtro).slice(0, 300) });
});
