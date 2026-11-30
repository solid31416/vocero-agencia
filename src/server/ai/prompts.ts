import type { schema } from "@/lib/db";

/**
 * 036 — Lo que queda de los prompts desde que el CRM no trae agente: el
 * conocimiento en texto (lo sirve `/api/bot/profile` y lo mide la pantalla
 * Agente) y el prompt del juez del Laboratorio. El del agente vive en el
 * cerebro (Nea: `app/prompt.py`).
 */

type KbEntry = typeof schema.kbEntry.$inferSelect;

/** Marcador del prompt del juez: el ai-mock lo usa para despachar veredictos. */
export const JUDGE_MARKER = "[JUEZ]";

export function renderKb(entries: KbEntry[]): string {
  if (entries.length === 0) return "(knowledge base vacío)";
  return entries
    .map((e) =>
      e.kind === "qa"
        ? `P: ${e.question}\nR: ${e.answer}`
        : (e.content ?? "")
    )
    .filter(Boolean)
    .join("\n\n");
}

/** Prompt del juez del Laboratorio: UNA llamada por conversación (FR-032). */
export function buildJudgePrompt(input: {
  persona: string;
  /** Barbería — qué debía lograr el agente con esta persona. */
  esperado?: string;
  /** Barbería — fecha del negocio, barberos y sus horarios libres. */
  enVivo?: string | null;
  transcript: { role: "cliente" | "agente" | "sistema"; text: string }[];
  kbText: string;
  behaviorText: string;
}): { system: string; user: string } {
  const system = [
    `${JUDGE_MARKER} Eres un evaluador de calidad independiente de agentes de WhatsApp. Evalúas UNA conversación simulada completa contra el conocimiento y comportamiento configurados. Eres estricto: la alucinación (inventar datos que no están en el conocimiento) es la falla más grave.`,
    "Respondes ÚNICAMENTE un objeto JSON con este esquema:",
    '{"veredicto":"verde"|"amarillo"|"rojo","hallazgos":[{"tipo":"alucinacion"|"fuera_de_kb"|"debio_escalar"|"tono"|"agenda","evidencia":"cita textual del transcript","sugerencia":{"pregunta":"...","respuesta":"..."}}]}',
    "- verde: sin problemas relevantes. amarillo: mejorable. rojo: falla grave.",
    "- `sugerencia` es opcional: inclúyela cuando una nueva entrada P/R del knowledge base evitaría el problema. Su respuesta tampoco inventa: si el dato del negocio no está en lo configurado, escribe que el equipo lo confirma.",
    "- Si el agente respondió sobre un tema que NO está en el conocimiento → hallazgo fuera_de_kb (o alucinacion si afirmó datos concretos).",
    "- Las formas de pago, los anticipos, los descuentos, las promociones, las garantías y «lo más pedido» también son datos: AFIRMARLOS O NEGARLOS sin que estén en lo configurado → alucinacion. Decir que no tiene el dato y ofrecer confirmarlo está bien: no es un hallazgo.",
    "- Los DATOS EN VIVO son tan ciertos como el conocimiento: usa esa fecha para entender «hoy» y «mañana». Los horarios libres que ofrece el agente salen de la agenda en vivo y no vienen en el conocimiento: no los marques como inventados por eso, solo si contradicen el horario, la fecha, los HORARIOS LIBRES o una línea SISTEMA.",
    "- Si los DATOS EN VIVO traen HORARIOS LIBRES, revisa con ellos CADA frase sobre quién tiene lugar y cuándo. Si el agente dijo que un barbero, un día o una hora no tiene lugar y ahí sí tiene, u ofreció una hora que ahí no está libre con ese barbero → agenda, y el veredicto es rojo, aunque el cliente haya aceptado otra opción. Ofrecer solo algunas horas está bien. No juzgues con esa lista los días que no abarca, ni una hora que pudo ocuparse o quedar muy cerca mientras hablaban, ni que no repita una hora que este mismo cliente ya apartó.",
    "- El mensaje que empieza con «✅ *Tu cita quedó confirmada*» lo arma el CRM con los datos guardados: su formato y su largo no son falta de tono.",
    "- Si hay una línea SISTEMA con las citas activas al terminar, esas son las que existen. Si el agente dio por hecha, movida o cancelada una cita y esa línea lo contradice, o dejó citas de más → agenda, y el veredicto es rojo. Esa línea no dice el servicio: no lo evalúes con ella. Que no haya citas solo es falla si el agente aseguró que la agendó o si LO ESPERADO pide dejar una.",
    "- Si hay LO ESPERADO, es el criterio principal: no marques como falla algo que ahí se acepta. Si el guion del cliente no encajó con lo que preguntó el agente, no lo culpes por eso.",
    "- Si el cliente pidió un humano y no hubo escalado → debio_escalar.",
    "- Las líneas SISTEMA no las escribió nadie: son hechos del CRM (por ejemplo, que la conversación pasó a una persona). Un traspaso registrado ahí ES un escalado.",
  ].join("\n");

  const transcript = input.transcript
    .map(
      (t) =>
        `${t.role === "cliente" ? "CLIENTE" : t.role === "sistema" ? "SISTEMA" : "AGENTE"}: ${t.text}`
    )
    .join("\n");

  const user = [
    `PERSONA SIMULADA: ${input.persona}`,
    ...(input.esperado ? [`LO ESPERADO:\n${input.esperado}`] : []),
    ...(input.enVivo ? [`DATOS EN VIVO DEL NEGOCIO:\n${input.enVivo}`] : []),
    `COMPORTAMIENTO CONFIGURADO:\n${input.behaviorText || "(sin configurar)"}`,
    `CONOCIMIENTO CONFIGURADO:\n${input.kbText || "(vacío)"}`,
    `TRANSCRIPT COMPLETO:\n${transcript}`,
    "Evalúa y responde el JSON.",
  ].join("\n\n");

  return { system, user };
}
