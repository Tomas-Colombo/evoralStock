import type { CondicionPago } from '@/lib/types/cuenta-corriente'

/**
 * Calcula la fecha de vencimiento (`YYYY-MM-DD`) a partir de la fecha del
 * ingreso en la zona del tenant y un plazo en días (1..365).
 * Sin plazo o en contado devuelve `null`.
 */
export function calcularFechaVencimiento(
  condicion: CondicionPago,
  fechaIngresoIso: string,
  plazoDias: number | null,
): string | null {
  if (condicion === 'contado' || plazoDias == null) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaIngresoIso)) return null
  if (!Number.isInteger(plazoDias) || plazoDias < 1 || plazoDias > 365) return null

  const [anio, mes, dia] = fechaIngresoIso.split('-').map(Number)
  const fecha = new Date(anio, mes - 1, dia + plazoDias)
  const y = fecha.getFullYear()
  const m = String(fecha.getMonth() + 1).padStart(2, '0')
  const d = String(fecha.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Texto descriptivo de la condición aplicada en Nuevo ingreso / Nuevo producto (REQ-CCP-12).
 */
export function textoCondicionAplicada(
  condicion: CondicionPago,
  fechaVencimiento: string | null,
): string {
  if (condicion === 'contado') {
    return 'Entra de contado.'
  }
  if (!fechaVencimiento) {
    return 'Entra en cuenta corriente, sin vencimiento.'
  }
  const [, mes, dia] = fechaVencimiento.split('-')
  return `Entra en cuenta corriente: vence el ${dia}/${mes}.`
}
