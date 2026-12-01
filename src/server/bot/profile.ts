import type { schema } from "@/lib/db";
import { renderKb } from "@/server/ai/prompts";
import { herramientasEfectivas, rolDe } from "@/lib/agent-roles";

type AgentProfile = typeof schema.agentProfile.$inferSelect;
type KbEntry = typeof schema.kbEntry.$inferSelect;

/**
 * Payload del perfil del agente para un cerebro externo.
 *
 * `enabled` NO viaja: ese flag gobierna la IA in-process de Vocero; el bot
 * externo se pausa por conversación (`aiEnabled` del contexto y los handoffs),
 * no por este endpoint. `resources` nace vacío para que el shape del consumidor
 * no cambie cuando existan recursos alternativos reales.
 *
 * 034 — `role` y `tools`: qué hace el agente y con qué herramientas (las
 * claves de `src/lib/agent-roles.ts`; `escalar` siempre). Aditivas: un cerebro
 * que no las conozca las ignora y enciende todo, como antes.
 *
 * 036 — `llm`: con qué piensa el cerebro sin llave propia. `path` es el proxy
 * (`/api/bot/llm`, que le pone la llave de Ajustes → IA) y `model`, el que
 * eligió el negocio. `null` sin proveedor de IA configurado o con la llave
 * pausada: el cerebro no tiene con qué pensar por el CRM.
 *
 * Barbería — `faq`: las preguntas y respuestas de Conocimiento, una por una y
 * en el mismo orden que en `kb` (que no cambia). Con ellas Nea manda la
 * respuesta guardada tal cual. Aditiva: quien no la conozca la ignora.
 */
export type BotLlm = { path: string; model: string } | null;

/**
 * El conocimiento completo, tal como lo lee el agente: lo escrito en Agente →
 * Conocimiento y, al final, lo que el negocio capturó en Ajustes
 * (`conocimientoDelNegocio`). El juez del Laboratorio usa este mismo texto.
 * El aviso de «vacío» solo sale cuando de verdad no hay nada.
 */
export function armarConocimiento(kb: KbEntry[], negocio: string | null): string {
  if (!negocio?.trim()) return renderKb(kb);
  return kb.length ? [renderKb(kb), negocio].filter((t) => t.trim()).join("\n\n") : negocio;
}

export function serializeBotProfile(
  profile: AgentProfile,
  kb: KbEntry[],
  llm: BotLlm = null,
  /** Barbería — datos del local, horario y precios, al final del conocimiento. */
  negocio: string | null = null
) {
  return {
    profile: {
      name: profile.name,
      tone: profile.tone ?? null,
      instructions: profile.instructions ?? null,
      escalationRules: profile.escalationRules ?? null,
      greeting: profile.greeting ?? null,
      role: rolDe(profile.role).clave,
      tools: herramientasEfectivas(profile.tools),
    },
    kb: armarConocimiento(kb, negocio),
    faq: kb.flatMap((e) =>
      e.kind === "qa" && e.question && e.answer ? [{ question: e.question, answer: e.answer }] : []
    ),
    resources: [] as { label: string; url: string }[],
    llm,
  };
}
