import { apiError, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { resumir } from "@/lib/caja";
import { businessTimezone, PeriodError, resolvePeriod } from "@/server/analytics/period";
import { cajaEnabled } from "@/server/caja/flag";
import { catalogo, cobrosEntre, leerConfig, porCobrar } from "@/server/caja/store";
import { todayInTz } from "@/lib/time/slots";

export const dynamic = "force-dynamic";

/**
 * Barbería — la Caja de un periodo (`?from=AAAA-MM-DD&to=AAAA-MM-DD`, por
 * defecto hoy) en la zona del negocio: lo cobrado, lo que falta por cobrar y
 * el corte por barbero con su comisión.
 */
export const GET = withAuth(async (session, req: Request) => {
  if (!cajaEnabled()) return new Response(null, { status: 404 });
  const org = session.organizationId;
  const url = new URL(req.url);
  const timezone = await businessTimezone(org);
  const hoy = todayInTz(new Date(), timezone);
  let periodo;
  try {
    periodo = resolvePeriod({
      from: url.searchParams.get("from") || hoy,
      to: url.searchParams.get("to") || url.searchParams.get("from") || hoy,
      timezone,
    });
  } catch (err) {
    if (err instanceof PeriodError) return apiError(400, "periodo_invalido", err.message);
    throw err;
  }
  const [config, cobros, pendientes, { barberos, servicios }] = await Promise.all([
    leerConfig(org),
    cobrosEntre(org, periodo.start, periodo.end),
    porCobrar(org, periodo.start, periodo.end),
    catalogo(org),
  ]);
  // Los barberos dados de baja solo salen en el corte si cobraron algo.
  const conCobro = new Set(cobros.map((c) => c.barberoId));
  const enCorte = barberos.filter((b) => b.active || conCobro.has(b.id));
  return Response.json({
    periodo: { from: periodo.dto.from, to: periodo.dto.to, hoy, timezone },
    config,
    cobros,
    porCobrar: pendientes,
    resumen: resumir(cobros, enCorte, config),
    barberos: barberos.filter((b) => b.active).map(({ id, name }) => ({ id, name })),
    servicios,
    puedeEditar: canConfigure(session.role),
  });
});
