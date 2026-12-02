import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getEnv } from "@/lib/env";
import {
  armarTexto,
  DIAS_PARA_CONTESTAR,
  esBaja,
  leerCalificacion,
  leerFilaResena,
  primerNombre,
  textoAvisoBajo,
} from "@/lib/resenas";
import { publish } from "@/server/events/bus";
import { sendText } from "@/server/inbox/send";
import { resenasEnabled } from "./flag";
import { anotarCalificacion, envioPorId, leerConfig, pendienteDelContacto } from "./store";

/**
 * Barbería — cuando el cliente contesta «Califícanos».
 *
 * Cuenta como calificación la fila que tocó en la lista, o un mensaje que sea
 * SOLO un número del 1 al 5 («5», «4 estrellas», «⭐⭐⭐») mientras tiene una
 * pregunta sin contestar de los últimos 3 días. Eso lo atiende el CRM (no
 * despierta al agente); cualquier otra cosa sigue su camino normal.
 */

export type Calificacion = { envioId: string; calificacion: number };

/** ¿Este mensaje entrante es la calificación de una pregunta pendiente? Nunca lanza. */
export async function detectarCalificacion(input: {
  organizationId: string;
  waIdentity: string;
  filaId: string | null | undefined;
  texto: string | null | undefined;
}): Promise<Calificacion | null> {
  if (!resenasEnabled()) return null;
  try {
    const fila = leerFilaResena(input.filaId);
    if (fila) return { envioId: fila.envioId, calificacion: fila.calificacion };
    const n = leerCalificacion(input.texto);
    if (n === null) return null;
    const desde = new Date(Date.now() - DIAS_PARA_CONTESTAR * 86_400_000);
    const pendiente = await pendienteDelContacto(input.organizationId, input.waIdentity, desde);
    return pendiente ? { envioId: pendiente.id, calificacion: n } : null;
  } catch (err) {
    console.warn("[resenas] no se pudo revisar la calificación:", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Anota la calificación y le contesta al cliente con el enlace de Google (a
 * todos, también a quien calificó bajo). Si es baja, le avisa al dueño.
 * Nunca lanza: un fallo aquí no puede tumbar el webhook de Meta.
 */
export async function atenderCalificacion(input: {
  organizationId: string;
  conversationId: string;
  contactId: string;
  calificacion: Calificacion;
}): Promise<void> {
  const { organizationId } = input;
  const { envioId, calificacion } = input.calificacion;
  try {
    const envio = await envioPorId(organizationId, envioId);
    // La pregunta tiene que ser de ESTE cliente.
    if (!envio || envio.contactId !== input.contactId) return;
    // Un reintento de Meta, o un segundo número: solo cuenta la primera.
    if (!(await anotarCalificacion(organizationId, envio.id, calificacion, new Date()))) return;

    const config = await leerConfig(organizationId);
    const enlace = config.enlace ?? "";
    const baja = esBaja(calificacion);
    await sendText({
      organizationId,
      conversationId: input.conversationId,
      text: armarTexto(baja ? config.textoBajo : config.textoBueno, {
        nombre: primerNombre(envio.contacto),
        enlace,
        barbero: envio.barbero,
      }),
    });

    // Que quede también en la cita, a la vista en Citas.
    await getDb()
      .update(schema.booking)
      .set({
        notes: sql`concat_ws(chr(10), nullif(${schema.booking.notes}, ''), ${`⭐ Calificó ${calificacion} de 5`}::text)`,
        updatedAt: new Date(),
      })
      .where(scoped(schema.booking.organizationId, organizationId, eq(schema.booking.id, envio.bookingId)));
    publish(organizationId, { type: "booking.updated", data: { bookingId: envio.bookingId } });

    if (baja && config.telefonoDueno) {
      const bandeja = `${getEnv().APP_BASE_URL.replace(/\/$/, "")}/inbox?conversation=${input.conversationId}`;
      // Import diferido: la ingesta importa este módulo; así no hay ciclos.
      const { avisarAlDueno } = await import("@/server/contador-mensajes/worker");
      const salida = await avisarAlDueno(
        organizationId,
        { telefonoDueno: config.telefonoDueno, plantillaId: null },
        textoAvisoBajo({ contacto: envio.contacto ?? "", calificacion, barbero: envio.barbero, enlace: bandeja }),
        ""
      );
      console.info(`[resenas] aviso de calificación baja (${envio.id}): ${salida}`);
    }
  } catch (err) {
    console.warn(
      `[resenas] no se atendió la calificación ${calificacion} (${envioId}):`,
      err instanceof Error ? err.message : err
    );
  }
}
