/** Cómo se cargó el costo de una línea de ingreso: por unidad o por el total. */
export type ModoCosto = 'unitario' | 'total'

// La base guarda el costo unitario en numeric(14, 2): se redondea acá para que
// la pantalla muestre lo mismo que se va a guardar.
const aCentavos = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/**
 * Costo unitario de la línea como string de input ('' = sin costo cargado).
 * Se deriva siempre de lo tipeado: así, al cambiar la cantidad, queda fijo el
 * valor que escribió la persona y no un unitario ya redondeado.
 */
export function costoUnitarioDeLinea(modo: ModoCosto, costo: string, cantidad: string): string {
  if (modo === 'unitario' || costo.trim() === '') return costo
  const n = Number(cantidad || 0)
  return n > 0 ? String(aCentavos(Number(costo) / n)) : ''
}

/** Reexpresa el costo al cambiar de modo, sin alterar lo que vale la línea. */
export function convertirCosto(
  desde: ModoCosto,
  hacia: ModoCosto,
  costo: string,
  cantidad: string,
): string {
  const n = Number(cantidad || 0)
  if (desde === hacia || costo.trim() === '' || n <= 0) return costo
  return hacia === 'total'
    ? String(aCentavos(Number(costo) * n))
    : costoUnitarioDeLinea('total', costo, cantidad)
}
