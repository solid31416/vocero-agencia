"use client";

import { createContext, useContext } from "react";

const PowerUserContext = createContext(false);
const AdministraContext = createContext(false);

/**
 * Barbería — dice a las pantallas compartidas (Bandeja, Citas, recordatorios)
 * si quien mira es el power user. Lo decide el servidor en el layout. Solo
 * sirve para no enseñar enlaces a pantallas que la persona no puede abrir:
 * el permiso de verdad lo revisan las páginas y las rutas.
 */
export function PowerUserProvider({
  activo,
  administra = activo,
  children,
}: {
  activo: boolean;
  /** Quien administra el negocio (también el power user). */
  administra?: boolean;
  children: React.ReactNode;
}) {
  return (
    <PowerUserContext.Provider value={activo}>
      <AdministraContext.Provider value={administra}>{children}</AdministraContext.Provider>
    </PowerUserContext.Provider>
  );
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

/**
 * Pinta `children` a quien administra (el administrador y el power user) y
 * `fallback` al equipo. Para enlaces a Plantillas.
 */
export function SoloAdministracion({
  children,
  fallback = null,
}: {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}) {
  return <>{useContext(AdministraContext) ? children : fallback}</>;
}
