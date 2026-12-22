/**
 * Formato del número corrido de venta en texto suelto (título del detalle y
 * ticket). En tablas y Excel va el número solo: ya lo identifica la columna "N°".
 * Sin ceros adelante: `125` → `"N° 125"`.
 */
export function formatearNumeroVenta(numero: number): string {
  return `N° ${numero}`
}
