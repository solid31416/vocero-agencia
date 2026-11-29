/**
 * Treviño AI — Plantillas sugeridas en Ajustes → Plantillas.
 *
 * Salen como tarjetas listas para revisar: el dueño decide cuáles manda a
 * revisión de Meta (nada se manda solo). Las cinco primeras son las que piden
 * los módulos de la agencia (recordatorios, seguimiento y avisos al dueño); las
 * otras tres son para escribirle a mano a un cliente fuera de las 24 h.
 *
 * {{1}} siempre es el nombre del cliente; en las de llamada, {{2}} la fecha y
 * {{3}} la hora (el mismo orden que usa el módulo de recordatorios).
 */

export type CategoriaSugerida = "UTILITY" | "MARKETING";

export interface PlantillaSugerida {
  /** Título corto del botón/tarjeta. */
  title: string;
  /** Nombre interno para Meta: minúsculas, números y guion bajo. */
  name: string;
  category: CategoriaSugerida;
  body: string;
  /** Un ejemplo por variable, en orden: Meta los pide para revisarla. */
  examples: string[];
  /** Dónde se usa, en palabras del dueño. */
  para: string;
}

export const PLANTILLAS_SUGERIDAS: readonly PlantillaSugerida[] = [
  {
    title: "Recordatorio de llamada",
    name: "recordatorio_llamada",
    category: "UTILITY",
    body: "Hola {{1}}, te recordamos tu llamada con Treviño AI el {{2}} a las {{3}}. Si necesitas cambiarla, respóndenos por aquí.",
    examples: ["Ana", "martes 2 de diciembre", "11:00 am"],
    para: "Recordatorios de cita (Ajustes → Agenda)",
  },
  {
    title: "Seguimiento a los 3 días",
    name: "seguimiento_3_dias",
    category: "MARKETING",
    body: "Hola {{1}}, ¿pudiste revisar la información que te compartimos? Si te quedó alguna duda, con gusto te ayudo por aquí.",
    examples: ["Ana"],
    para: "Seguimiento automático, primer paso",
  },
  {
    title: "Seguimiento a los 7 días",
    name: "seguimiento_7_dias",
    category: "MARKETING",
    body: "Hola {{1}}, seguimos al pendiente de tu proyecto. ¿Te gustaría que agendemos una llamada de 15 minutos para resolver tus dudas?",
    examples: ["Ana"],
    para: "Seguimiento automático, segundo paso",
  },
  {
    title: "Seguimiento a los 30 días",
    name: "seguimiento_30_dias",
    category: "MARKETING",
    body: "Hola {{1}}, hace un tiempo platicamos sobre automatizar tu negocio con IA. Si todavía te interesa, contesta este mensaje y te atendemos con gusto.",
    examples: ["Ana"],
    para: "Seguimiento automático, último paso",
  },
  {
    title: "Aviso para el dueño",
    name: "aviso_dueno",
    category: "UTILITY",
    body: "Aviso de tu CRM Treviño AI: {{1}}. Entra al CRM para ver el detalle.",
    examples: ["un cliente lleva 15 minutos esperando respuesta"],
    para: "Avisos a ti («Nadie ha contestado», contador de mensajes)",
  },
  {
    title: "Confirmación de llamada",
    name: "confirmacion_llamada",
    category: "UTILITY",
    body: "Hola {{1}}, tu llamada con Treviño AI quedó agendada para el {{2}} a las {{3}}. Te marcamos a este número.",
    examples: ["Ana", "martes 2 de diciembre", "11:00 am"],
    para: "Confirmar a mano una llamada que agendaste tú",
  },
  {
    title: "Retomar la conversación",
    name: "retomar_conversacion",
    category: "MARKETING",
    body: "Hola {{1}}, te escribe Treviño AI. Quedamos pendientes de platicar sobre tu proyecto, ¿te late que lo retomemos?",
    examples: ["Ana"],
    para: "Volver a escribirle a un cliente que se enfrió",
  },
  {
    title: "Propuesta enviada",
    name: "propuesta_enviada",
    category: "UTILITY",
    body: "Hola {{1}}, ya te compartimos la propuesta para {{2}}. Cualquier duda, respóndenos por aquí.",
    examples: ["Ana", "tu agente de WhatsApp"],
    para: "Avisar que ya le mandaste la propuesta",
  },
];
