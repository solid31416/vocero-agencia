import { withPowerUser } from "@/lib/api";
import * as h from "@/server/http/agent-simulate";

export const dynamic = "force-dynamic";
// Espera la respuesta del cerebro real (hasta ~90 s).
export const maxDuration = 300;

/**
 * Barbería — «Probar una pregunta» del Laboratorio: la misma simulación de la
 * API v1, con la sesión del power user. Así no hace falta encender `API_V1`
 * ni crear una llave.
 */
export const POST = withPowerUser(h.POST);
