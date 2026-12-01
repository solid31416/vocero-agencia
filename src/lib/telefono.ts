/**
 * Barbería — el teléfono que se captura a mano en la pantalla. El servidor
 * exige el código de país y no supone ninguno; aquí, en una barbería de
 * México, 10 dígitos son un número mexicano y se les pone el 52. Con «+» o con
 * más dígitos, ya trae su código y se respeta.
 */
export function telefonoConPais(texto: string): string {
  const digitos = texto.replace(/\D/g, "");
  return digitos.length === 10 && !texto.trim().startsWith("+") ? `52${digitos}` : digitos;
}

/** Con código de país y número; ningún código empieza con 0. */
export function telefonoCompleto(texto: string): boolean {
  return /^[1-9]\d{10,14}$/.test(telefonoConPais(texto));
}
