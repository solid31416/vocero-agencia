import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { herramientasEfectivas } from "@/lib/agent-roles";
import {
  elegirEjemplo,
  paraElAgente,
  type BibliotecaParaAgente,
  type FormatoEjemplo,
} from "@/lib/biblioteca";
import { SendError, sendMediaMessage } from "@/server/inbox/send";
import { guardarRespuestaDePrueba } from "@/server/lab/sandbox";
import { bibliotecaEnabled } from "./flag";
import { enviosDe, leerArchivo, leerBinario, listarArchivos, registrarEnvio } from "./store";

/**
 * Módulo de la agencia — lo que el agente ve y hace con la Biblioteca.
 *
 * El agente recibe los giros que tienen ejemplo y pide «el de este giro»; el
 * CRM elige el archivo y lo manda por el mismo camino que un adjunto de la
 * bandeja (ventana de 24 h, guard del Laboratorio), marcado como de la IA
 * para que no la pause como si hubiera escrito una persona.
 */

async function herramientaEncendida(organizationId: string): Promise<boolean> {
  const [perfil] = await getDb()
    .select({ tools: schema.agentProfile.tools })
    .from(schema.agentProfile)
    .where(scoped(schema.agentProfile.organizationId, organizationId))
    .limit(1);
  return herramientasEfectivas(perfil?.tools).includes("biblioteca");
}

/** Lo que va en el contexto; null si la biblioteca no aplica a este agente. */
export async function bibliotecaParaElAgente(
  organizationId: string,
  conversationId: string
): Promise<BibliotecaParaAgente | null> {
  if (!bibliotecaEnabled()) return null;
  if (!(await herramientaEncendida(organizationId))) return null;
  const [archivos, previos] = await Promise.all([
    listarArchivos(organizationId),
    enviosDe(organizationId, conversationId),
  ]);
  return paraElAgente(archivos, previos);
}

export type ResultadoEnvio =
  | { ok: true; messageId: string; titulo: string; giro: string; general: boolean }
  | { ok: false; status: number; codigo: string; detalle: string };

export async function enviarEjemplo(input: {
  organizationId: string;
  conversationId: string;
  giro: string;
  formato: FormatoEjemplo;
  reenviar: boolean;
  esPrueba: boolean;
}): Promise<ResultadoEnvio> {
  const { organizationId, conversationId } = input;
  if (!(await herramientaEncendida(organizationId))) {
    return {
      ok: false,
      status: 409,
      codigo: "herramienta_apagada",
      detalle: "La herramienta «Mandar ejemplos» está apagada en el perfil del agente",
    };
  }
  const [archivos, previos] = await Promise.all([
    listarArchivos(organizationId),
    enviosDe(organizationId, conversationId),
  ]);
  const eleccion = elegirEjemplo(archivos, previos, input);
  if (!eleccion.ok) return { ...eleccion, status: 409 };

  const { id, titulo, giro } = eleccion.archivo;
  let messageId: string;

  if (input.esPrueba) {
    // Laboratorio: no sale nada; queda en el hilo qué se habría mandado.
    const guardada = await guardarRespuestaDePrueba({
      organizationId,
      conversationId,
      text: `📎 [Ejemplo de la Biblioteca: ${titulo} · ${giro}]`,
    });
    messageId = guardada.messageId;
  } else {
    const perdido = {
      ok: false,
      status: 409,
      codigo: "archivo_perdido",
      detalle: "Ese ejemplo ya no está en el servidor; no lo prometas y sigue con la conversación",
    } as const;
    const fila = await leerArchivo(organizationId, id);
    if (!fila) return perdido;
    const data = await leerBinario(organizationId, id).catch(() => null);
    if (!data) {
      console.error(`[biblioteca] falta el archivo de ${id}`);
      return perdido;
    }
    try {
      const r = await sendMediaMessage({
        conversationId,
        organizationId,
        file: { data, mimeType: fila.mime, fileName: fila.nombreArchivo },
        aiGenerated: true,
      });
      messageId = r.messageId;
    } catch (err) {
      if (!(err instanceof SendError)) throw err;
      const red = err.code === "upload_failed" || err.code === "meta_unavailable";
      return { ok: false, status: red ? 502 : 409, codigo: err.code, detalle: err.message };
    }
  }

  // Ya salió: si no se puede anotar, no se le dice al agente que falló
  // (lo volvería a mandar).
  await registrarEnvio({ organizationId, archivoId: id, conversationId, messageId }).catch((err) =>
    console.error(`[biblioteca] no se anotó el envío de ${id}:`, err)
  );
  return { ok: true, messageId, titulo, giro, general: eleccion.general };
}
