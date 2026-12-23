import { convertirUsdEnArsSeguro } from '@/lib/cotizacion/convertir'
import { costoUnitarioDeLinea, type ModoCosto } from './costo-linea'

export interface FilaIngresoCalculable {
  cantidad: string
  costo: string
  modoCosto: ModoCosto
}

/** Costo por unidad de la fila, que es lo que se guarda. */
export function unitarioDeFila(f: FilaIngresoCalculable): string {
  return costoUnitarioDeLinea(f.modoCosto, f.costo, f.cantidad)
}

/** Total de costo en la moneda cargada (ARS o USD). */
export function totalCostoFilas(filas: readonly FilaIngresoCalculable[]): number {
  return filas.reduce(
    (a, f) => a + Number(f.cantidad || 0) * Number(unitarioDeFila(f) || 0),
    0,
  )
}

/**
 * Total estimado en pesos de un ingreso en USD, calculado igual que se guarda:
 * suma de `cantidad * convertirUsdEnArs(unitario, cotizacion)` por fila.
 */
export function totalEstimadoArsFilas(
  filas: readonly FilaIngresoCalculable[],
  cotizacion: number | null | undefined,
): number | null {
  if (cotizacion == null || !Number.isFinite(cotizacion) || cotizacion <= 0) return null
  let total = 0
  for (const f of filas) {
    const cant = Number(f.cantidad || 0)
    const unit = Number(unitarioDeFila(f) || 0)
    if (cant <= 0 || unit <= 0) continue
    const unitArs = convertirUsdEnArsSeguro(unit, cotizacion)
    if (unitArs != null) total += cant * unitArs
  }
  return total
}

/**
 * Al cambiar la cantidad (que manda), si los talles asignados la superan,
 * se vacían para volver a distribuir.
 */
export function aplicarCantidadFila<
  T extends { cantidad: string; talles: { cantidad: number }[] },
>(fila: T, cantidadLimpia: string): T {
  const n = Number(cantidadLimpia || 0)
  const sum = fila.talles.reduce((a, t) => a + t.cantidad, 0)
  return {
    ...fila,
    cantidad: cantidadLimpia,
    talles: fila.talles.length > 0 && sum > n ? [] : fila.talles,
  }
}
