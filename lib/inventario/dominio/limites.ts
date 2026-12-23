import type { EstadoItem } from '@/lib/types/inventario'

/**
 * Topes de unidades, compartidos por el formulario y las Server Actions.
 *
 * Vive acá (sin `'use client'` ni `'server-only'`) porque lo necesitan los dos
 * lados: el input clampea para que el usuario vea el límite, y la action lo
 * vuelve a chequear porque el payload lo arma el navegador y se puede falsear.
 */

/**
 * Unidades máximas que puede generar UNA operación (alta o ingreso completo).
 * Era 5000, pero cada unidad es una fila con su código y la base corta a los
 * 8 s (`statement_timeout`): una carga así no llegaba a confirmarse.
 */
export const MAX_UNIDADES_OPERACION = 500

/** Unidades máximas por línea: una sola línea puede ocupar toda la carga. */
export const MAX_UNIDADES_LINEA = MAX_UNIDADES_OPERACION

/** Desde cuántas unidades restantes se avisa que la carga está por llenarse. */
export const AVISO_UNIDADES_RESTANTES = 50

/** Slug que devuelven las actions cuando la carga se pasa del máximo. */
export const CARGA_EXCEDE_MAXIMO = 'carga-excede-maximo'

/** Tope de etiquetas por tanda de impresión. */
export const ETIQUETAS_MAX = 200

/**
 * Estados de `item_producto` que admiten impresión o reimpresión de etiqueta.
 * Los ítems vendidos, dados de baja, devueltos o en poder de revendedora nunca
 * deben volver a etiquetarse en el local.
 */
export const ESTADOS_IMPRIMIBLES: readonly EstadoItem[] = ['disponible', 'reservado'] as const

/**
 * Tope del PDF de remito, atado al `bodySizeLimit` de Server Actions de Next
 * (1MB por defecto; `next.config.ts` no lo cambia). Por encima de eso el
 * request muere en el framework y la action ni se ejecuta, así que el cap
 * explícito existe para dar un mensaje entendible en vez de un error opaco.
 * Si algún día hay que aceptar remitos escaneados, se suben los DOS números.
 */
export const MAX_PDF_BYTES = 1024 * 1024

/**
 * Valida las unidades de una línea. Devuelve el mensaje de error, o `null` si
 * está bien — así encaja directo en el `reason` que devuelven las actions.
 *
 * Rechaza fraccionarios de forma explícita: cada unidad es una fila en
 * `item_producto`, así que "2,5 unidades" no tiene representación posible.
 */
export function unidadesInvalidas(cantidad: unknown, contexto: string): string | null {
  if (typeof cantidad !== 'number' || !Number.isInteger(cantidad) || cantidad <= 0) {
    return `cantidad inválida en "${contexto}": tiene que ser un entero positivo`
  }
  if (cantidad > MAX_UNIDADES_LINEA) {
    return CARGA_EXCEDE_MAXIMO
  }
  return null
}

/**
 * Valida un monto (costo, precio). Devuelve el mensaje de error o `null`.
 *
 * El `typeof` no es paranoia: el payload lo arma el navegador, y un
 * `"NaN"` string llega hasta `::numeric` en Postgres, donde `'NaN'::numeric`
 * es un valor válido que además pasa cualquier `check (>= 0)` porque NaN se
 * ordena como mayor que todo.
 */
export function montoInvalido(monto: unknown, contexto: string): string | null {
  if (monto == null) return null
  if (typeof monto !== 'number' || !Number.isFinite(monto)) {
    return `costo inválido en "${contexto}"`
  }
  if (monto < 0) return `el costo en "${contexto}" no puede ser negativo`
  return null
}

export function excedeMaximoOperacion(total: number): boolean {
  return total > MAX_UNIDADES_OPERACION
}

/** Aviso mientras se carga: cerca del máximo, en el máximo o pasado. `null` si sobra lugar. */
export function avisoCupoUnidades(total: number): string | null {
  const restantes = MAX_UNIDADES_OPERACION - total
  if (restantes > AVISO_UNIDADES_RESTANTES) return null
  if (restantes < 0) {
    return `Te pasaste por ${-restantes} del máximo de ${MAX_UNIDADES_OPERACION} unidades por carga. Dividila en varias.`
  }
  if (restantes === 0) return `Llegaste al máximo de ${MAX_UNIDADES_OPERACION} unidades por carga.`
  const quedan = restantes === 1 ? 'Te queda 1 unidad' : `Te quedan ${restantes} unidades`
  return `${quedan} para llegar al máximo de ${MAX_UNIDADES_OPERACION} por carga.`
}
