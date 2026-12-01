import { and, desc, eq, gte, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import type { DatosLocal } from "@/lib/datos-local";
import { fechaYHora, primerNombre } from "@/lib/recordatorios";
import { agendaEnabled } from "@/server/agenda/flag";
import { getSettings } from "@/server/agenda/settings";
import { leerDatosLocal } from "./local";
import { personaDeNotas } from "./para-quien";

/**
 * Barbería — la confirmación completa de una cita que apartó el agente.
 *
 * Al reservar, Nea no deja la confirmación en manos del modelo: manda su frase
 * fija, «Listo, tu cita quedó confirmada para …» (`finalize_reply`). Aquí esa
 * frase se cambia por los datos GUARDADOS de la cita, en el MISMO mensaje: uno
 * aparte le llegaría repetido al cliente.
 *
 * Sin servicio, duración ni precio: las citas del agente no guardan el
 * servicio, y ponerlos sería adivinar.
 */

/** La frase fija de Nea. Si un día cambia, el mensaje sale como ella lo mandó. */
const FRASE_DE_NEA = /^Listo, tu cita quedó confirmada para [^\n]+/;

/** Nea contesta segundos después de reservar; más tarde ya no es ese turno. */
const RECIENTE_MS = 5 * 60_000;

export const TITULO_CONFIRMACION = "✅ *Tu cita quedó confirmada*";

/** Pura: los datos de la cita como mensaje. Lo que falta no sale. */
export function textoDeConfirmacion(d: {
  nombre: string | null;
  /** Solo si es para otra persona, p. ej. «hijo». */
  paraQuien?: string | null;
  barbero: string | null;
  cuando: Date;
  zona: string;
  local: Pick<DatosLocal, "direccion" | "mapa" | "reglas">;
}): string {
  const { fecha, hora } = fechaYHora(d.cuando, d.zona);
  const nombre = primerNombre(d.nombre);
  const bloques = [
    [TITULO_CONFIRMACION],
    [
      nombre && `👤 *Nombre:* ${nombre}`,
      d.paraQuien && `👥 *Para:* ${d.paraQuien}`,
      d.barbero && `💈 *Barbero:* ${d.barbero}`,
      `📅 *Fecha:* ${fecha}`,
      `⏰ *Hora:* ${hora}`,
    ],
    [
      d.local.direccion.trim() && `📍 ${d.local.direccion.trim()}`,
      d.local.mapa.trim() && `🗺️ Mapa: ${d.local.mapa.trim()}`,
    ],
    [d.local.reglas.trim() && `📌 *Antes de venir:* ${d.local.reglas.trim()}`],
    ["¡Te esperamos! 😊"],
  ];
  return bloques
    .map((b) => b.filter(Boolean).join("\n"))
    .filter(Boolean)
    .join("\n\n");
}

/**
 * El texto que debe salir: la confirmación completa si este mensaje confirma
 * la cita que el agente acaba de apartar; si no, o si algo falla, el mismo.
 */
export async function completarConfirmacion(input: {
  organizationId: string;
  conversationId: string;
  channel: string;
  text: string;
  ahora?: Date;
}): Promise<string> {
  const { organizationId, conversationId, text } = input;
  const frase = text.match(FRASE_DE_NEA)?.[0];
  // Otros canales tienen topes más cortos y no pintan las negritas.
  if (!frase || input.channel !== "whatsapp" || !agendaEnabled()) return text;

  try {
    const db = getDb();
    const desde = new Date((input.ahora ?? new Date()).getTime() - RECIENTE_MS);
    const [cita] = await db
      .select({
        cuando: schema.booking.scheduledAt,
        creada: schema.booking.createdAt,
        notas: schema.booking.notes,
        nombre: schema.contact.name,
        barbero: schema.barbero.name,
      })
      .from(schema.booking)
      .leftJoin(schema.contact, eq(schema.contact.id, schema.booking.contactId))
      .leftJoin(schema.barbero, eq(schema.barbero.id, schema.booking.barberoId))
      .where(
        scoped(
          schema.booking.organizationId,
          organizationId,
          and(
            eq(schema.booking.conversationId, conversationId),
            eq(schema.booking.kind, "session"),
            eq(schema.booking.source, "ai"),
            eq(schema.booking.status, "agendada"),
            gte(schema.booking.createdAt, desde)
          )
        )
      )
      .orderBy(desc(schema.booking.createdAt))
      .limit(1);
    if (!cita) return text;

    // Solo la primera respuesta después de apartar: el modelo puede repetir la
    // frase más adelante y el cliente recibiría los datos dos veces. Un envío
    // fallido no cuenta, para que el reintento salga completo.
    const [yaContesto] = await db
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(
        scoped(
          schema.message.organizationId,
          organizationId,
          and(
            eq(schema.message.conversationId, conversationId),
            eq(schema.message.direction, "out"),
            eq(schema.message.aiGenerated, true),
            ne(schema.message.status, "failed"),
            gte(schema.message.createdAt, cita.creada)
          )
        )
      )
      .limit(1);
    if (yaContesto) return text;

    const [ajustes, local] = await Promise.all([
      getSettings(organizationId),
      leerDatosLocal(organizationId),
    ]);
    // Lo que Nea agregó después de su frase (p. ej. un enlace) se conserva.
    const resto = text.slice(frase.length).trim();
    const completa = textoDeConfirmacion({
      ...cita,
      paraQuien: personaDeNotas(cita.notas),
      zona: ajustes.timezone,
      local,
    });
    return resto ? `${completa}\n\n${resto}` : completa;
  } catch (err) {
    // La cita ya existe: un dato que no se pudo leer no deja al cliente sin respuesta.
    console.error("[confirmacion] no se pudo completar; sale la de Nea:", err);
    return text;
  }
}
