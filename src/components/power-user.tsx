"use client";

import { createContext, useContext } from "react";

const PowerUserContext = createContext(false);

/**
 * Barbería — dice a las pantallas compartidas (Bandeja, Citas, recordatorios)
 * si quien mira es el power user. Lo decide el servidor en el layout. Solo
 * sirve para no enseñar enlaces a pantallas que la persona no puede abrir:
 * el permiso de verdad lo revisan las páginas y las rutas.
 */
export function PowerUserProvider({ activo, children }: { activo: boolean; children: React.ReactNode }) {
  return <PowerUserContext.Provider value={activo}>{children}</PowerUserContext.Provider>;
}

/** Pinta `children` al power user y `fallback` a los demás. */
export function SoloPowerUser({
  children,
  fallback = null,
}: {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  return <>{useContext(PowerUserContext) ? children : fallback}</>;
}
