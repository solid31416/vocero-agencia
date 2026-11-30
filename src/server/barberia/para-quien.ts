/**
 * Barbería — para quién es cada cita.
 *
 * Desde un mismo WhatsApp se aparta para uno y para un hijo. El agente puede
 * tener UNA cita por venir por persona: así un segundo «sí» del cliente no la
 * duplica, y al mover se sabe cuál. La del cliente no lleva nada; la de otra
 * persona lleva «Para: hijo» en sus notas, que también ve la barbería.
 */

const PREFIJO = "Para: ";
const MAX = 60;

/** Cómo puede nombrar el agente al propio cliente. */
const TITULAR = new Set(["", "cliente", "titular", "contacto", "lead", "mismo", "misma", "yo"]);

/** Lo que no distingue a una persona: «para mi hijo» y «su hijo» son «hijo». */
const DE_SOBRA = new Set(["para", "a", "de", "del", "mi", "mis", "su", "sus", "el", "la", "los", "las", "un", "una"]);

/** Clave para comparar personas; `""` es el propio cliente. */
export function clavePersona(
  persona: string | null | undefined,
  nombreDelCliente: string | null = null
): string {
  const clave = limpia(persona);
  if (TITULAR.has(clave)) return "";
  // El agente a veces pone el nombre del cliente en vez de «cliente».
  const nombre = limpia(nombreDelCliente);
  return nombre && (clave === nombre || clave === nombre.split(" ")[0]) ? "" : clave;
}

function limpia(texto: string | null | undefined): string {
  return (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p && !DE_SOBRA.has(p))
    .join(" ");
}

/** Agrega para quién es a las notas de la cita; la del cliente queda igual. */
export function notasConPersona(
  notas: string | null | undefined,
  persona: string | null | undefined,
  nombreDelCliente: string | null = null
): string | null {
  if (clavePersona(persona, nombreDelCliente) === "") return notas ?? null;
  const linea = PREFIJO + persona!.replace(/\s+/g, " ").trim().slice(0, MAX);
  return notas ? `${linea}\n${notas}` : linea;
}

/** Para quién es según sus notas; `null` es el propio cliente. */
export function personaDeNotas(notas: string | null | undefined): string | null {
  const linea = (notas ?? "").split("\n").find((l) => l.startsWith(PREFIJO));
  return linea?.slice(PREFIJO.length).trim() || null;
}
