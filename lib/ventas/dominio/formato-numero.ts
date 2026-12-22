/**
 * Formato único del número corrido de venta para pantallas, ticket y Excel.
 * Sin ceros adelante: `125` → `"N° 125"`.
 */
export function formatearNumeroVenta(numero: number): string {
  return `N° ${numero}`
}
