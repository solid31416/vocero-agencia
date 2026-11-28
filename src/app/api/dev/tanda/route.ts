import { mockGuard } from "@/lib/dev-guard";
import { tandaRecordatorios } from "@/server/recordatorios/worker";
import { tandaVuelve } from "@/server/vuelve/worker";

export const dynamic = "force-dynamic";

/**
 * Entorno de pruebas — corre AHORA una pasada de un revisor de la barbería
 * (`?que=recordatorios|vuelve`), para que el E2E no espere su intervalo.
 * Detrás del gate de los mocks: en producción, 404 incondicional.
 */
export async function POST(req: Request) {
  const bloqueo = mockGuard();
  if (bloqueo) return bloqueo;
  const que = new URL(req.url).searchParams.get("que");
  if (que === "recordatorios") return Response.json({ enviados: await tandaRecordatorios() });
  if (que === "vuelve") return Response.json({ enviados: await tandaVuelve() });
  return Response.json({ error: "que=recordatorios|vuelve" }, { status: 400 });
}
