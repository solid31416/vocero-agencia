/**
 * Barbería — conexiones en tiempo real abiertas, por usuario. `/api/events`
 * revisa la sesión solo al abrirse: sin esto, una cuenta borrada seguiría
 * recibiendo los mensajes hasta cerrar la página. Al cerrarla aquí, el
 * navegador se reconecta y vuelve a pasar por la puerta.
 *
 * En globalThis, como el bus: una instancia = un proceso.
 */
const g = globalThis as unknown as { __barberiaConexiones?: Map<string, Set<() => void>> };

function conexiones(): Map<string, Set<() => void>> {
  return (g.__barberiaConexiones ??= new Map());
}

/** Anota cómo cerrar una conexión; devuelve la función para quitarla. */
export function registrarConexion(userId: string, cerrar: () => void): () => void {
  const todas = conexiones();
  const suyas = todas.get(userId) ?? new Set<() => void>();
  suyas.add(cerrar);
  todas.set(userId, suyas);
  return () => {
    suyas.delete(cerrar);
    if (suyas.size === 0 && todas.get(userId) === suyas) todas.delete(userId);
  };
}

export function cerrarConexiones(userId: string): void {
  for (const cerrar of [...(conexiones().get(userId) ?? [])]) cerrar();
}
