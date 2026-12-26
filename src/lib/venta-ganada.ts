import type { StageKind } from "@/lib/stage-color";

type Etapa = { id: string; kind: StageKind };

/** ¿Este cambio de etapa acaba de ganar la venta? Pasar de una ganada a otra no cuenta. */
export function ganaVenta(etapas: Etapa[], de: string | null, a: string): boolean {
  const tipo = (id: string | null) => etapas.find((e) => e.id === id)?.kind;
  return tipo(a) === "won" && tipo(de) !== "won";
}
