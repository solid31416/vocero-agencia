/**
 * Quién puede CONFIGURAR la instancia: conectar el número, pegar la llave de
 * IA, escribir el agente, encenderlo. En la raíz son dos roles: el `owner`
 * que crea la organización en el primer registro y el `admin` que Better Auth
 * conoce (hoy nadie lo asigna, pero es un rol de configuración y no de
 * operación). Un `member` del equipo atiende la Bandeja: no puede hacer
 * ninguno de los pasos de la guía de inicio, así que no se le enseña.
 *
 * Vive en `lib/` porque lo consultan los dos lados: el menú (cliente) y la
 * redirección de la raíz (servidor).
 */
export function canConfigure(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin";
}

/**
 * Barbería — el power user: quien instala y da soporte al CRM. Es la PRIMERA
 * cuenta que se registra (`owner`); el dueño de la barbería es `admin` y su
 * equipo, `member`. Solo el power user ve y cambia lo técnico: la IA, el
 * agente, la conexión de WhatsApp y demás canales, las plantillas y la API.
 *
 * Esto NO sustituye a `canConfigure`, que sigue siendo lo del negocio
 * (barberos, servicios, horario, marca…): eso lo maneja también el `admin`.
 */
export function esPowerUser(role: string | null | undefined): boolean {
  return role === "owner";
}

/** Cómo se le llama a cada rol en pantalla. */
export function etiquetaRol(role: string | null | undefined): string {
  if (esPowerUser(role)) return "Power user";
  return role === "admin" ? "Administrador" : "Equipo";
}

/** Qué cuentas puede crear cada quien. Nadie crea otro power user. */
export function rolesQuePuedeCrear(role: string | null | undefined): ("admin" | "member")[] {
  if (esPowerUser(role)) return ["admin", "member"];
  return role === "admin" ? ["member"] : [];
}
