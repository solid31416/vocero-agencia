/** «$1,250» o «$1,250.50»: sin centavos cuando no hay. */
export function pesos(cents: number): string {
  const decimales = cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(cents / 100);
}
