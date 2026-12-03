import { and, eq, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { publish } from "@/server/events/bus";
import { devolverALaIaSiToca, MOTIVOS_QUE_VUELVEN } from "@/server/inbox/reactivacion";

/**
 * Barbería (2026-12-03) — La IA vuelve sola con un reloj, sin esperar a que el
 * cliente escriba.
 *
 * Lo pidió el dueño: «que se reactive a los 5 minutos después del último
 * mensaje de la persona del CRM». Antes la vuelta solo se revisaba cuando el
 * cliente escribía, así que la pastilla del chat seguía en «Humano» aunque ya
 * hubieran pasado los minutos.
 *
 * Cada minuto revisa las conversaciones en pausa y les aplica la MISMA regla
 * de siempre (`devolverALaIaSiToca`, que bloquea la fila y anota la vuelta en
 * el hilo). Volver NO manda nada al cliente: el agente contesta solo cuando el
 * cliente escriba. Para que el seguimiento del cerebro no empuje a quien ya
 * atendió una persona, el contexto del bot lleva `lastTeamOutAt`.
 *
 * Nunca conversaciones de prueba. Un fallo aquí jamás tumba nada: la vuelta
 * cuando el cliente escribe sigue igual.
 */

const INTERVALO_MS = 60_000;
/** Tope por vuelta: lo que no alcance, el minuto siguiente. */
const MAX_POR_VUELTA = 200;

type Estado = { timer: ReturnType<typeof setInterval> | null; corriendo: boolean };
const g = globalThis as unknown as { __voceroIaVuelveReloj?: Estado };
function estado(): Estado {
  g.__voceroIaVuelveReloj ??= { timer: null, corriendo: false };
  return g.__voceroIaVuelveReloj;
}

export function iniciarRelojIaVuelve(): void {
  const e = estado();
  if (e.timer) return;
  e.timer = setInterval(() => void vueltaDelReloj(), INTERVALO_MS);
  e.timer.unref?.();
  console.log("[ia] reloj de la IA que vuelve sola encendido (cada minuto)");
}

/** Una vuelta del reloj. Devuelve cuántas conversaciones volvieron a la IA. */
export async function vueltaDelReloj(now: Date = new Date()): Promise<number> {
  const e = estado();
  if (e.corriendo) return 0;
  e.corriendo = true;
  let volvieron = 0;
  try {
    const c = schema.conversation;
    const enPausa = await getDb()
      .select({ id: c.id, organizationId: c.organizationId })
      .from(c)
      // Solo las que podrían volver: traspaso con un motivo que vuelve, o
      // pausa con fecha ya vencida. La hostilidad y la pausa indefinida no
      // entran (nunca vuelven solas) y no le quitan lugar a las demás.
      .where(
        and(
          eq(c.isTest, false),
          or(
            and(isNotNull(c.handoffAt), inArray(c.handoffReason, [...MOTIVOS_QUE_VUELVEN])),
            and(isNull(c.handoffAt), isNotNull(c.aiPausedUntil), lte(c.aiPausedUntil, now))
          )
        )
      )
      .limit(MAX_POR_VUELTA);
    for (const conv of enPausa) {
      const vuelta = await devolverALaIaSiToca(conv.organizationId, conv.id, now);
      if (!vuelta) continue;
      volvieron++;
      publish(conv.organizationId, {
        type: "conversation.updated",
        data: { conversation: { id: conv.id } },
      });
    }
  } catch (err) {
    console.warn("[ia] el reloj de la IA no pudo revisar:", err instanceof Error ? err.message : err);
  } finally {
    e.corriendo = false;
  }
  return volvieron;
}
