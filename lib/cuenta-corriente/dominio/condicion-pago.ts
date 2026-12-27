import type {
  CondicionHabitual,
  CondicionPago,
  ProveedorCondicionPagoRow,
} from '@/lib/types/cuenta-corriente'
import type { Moneda } from '@/lib/types/moneda'

/**
 * Resuelve el estado de condición de pago y moneda propuesta al elegir o crear
 * un proveedor en Nuevo ingreso y Nuevo producto.
 * Solo propone la moneda habitual del proveedor si el usuario no eligió moneda
 * y no hay costos cargados manualmente, por PDF o por calculadora de peso.
 */
export function resolverCambioProveedor(opts: {
  cuentaCorrienteHabilitada: boolean
  condicionHabitual?: Pick<ProveedorCondicionPagoRow, 'condicion_pago' | 'plazo_dias' | 'moneda'> | null
  monedaActual: Moneda
  monedaElegidaPorUsuario: boolean
  tieneCostoCargado: boolean
}): {
  condicionPago: CondicionPago
  plazoDias: number | null
  moneda: Moneda
} {
  const hab = opts.cuentaCorrienteHabilitada ? opts.condicionHabitual : null
  const condicionPago: CondicionPago = hab?.condicion_pago ?? 'contado'
  const plazoDias: number | null =
    condicionPago === 'cuenta_corriente' ? (hab?.plazo_dias ?? null) : null
  const debeProponerMoneda =
    opts.cuentaCorrienteHabilitada && !opts.monedaElegidaPorUsuario && !opts.tieneCostoCargado
  const moneda: Moneda = debeProponerMoneda ? (hab?.moneda ?? 'ARS') : opts.monedaActual
  return { condicionPago, plazoDias, moneda }
}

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
 * Calcula el plazo inicial en días (1..365) entre la fecha de la primera parte
 * (`YYYY-MM-DD`) y la fecha de vencimiento (`YYYY-MM-DD`).
 */
export function calcularPlazoInicial(
  condicion: CondicionPago,
  fechaPrimeraParteIso: string,
  fechaVencimientoIso: string | null,
): number | null {
  if (condicion !== 'cuenta_corriente' || !fechaVencimientoIso) return null
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fechaPrimeraParteIso) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(fechaVencimientoIso)
  ) {
    return null
  }
  const [y1, m1, d1] = fechaPrimeraParteIso.split('-').map(Number)
  const [y2, m2, d2] = fechaVencimientoIso.split('-').map(Number)
  const diffDias = Math.round(
    (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000,
  )
  return diffDias >= 1 && diffDias <= 365 ? diffDias : null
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

/** Lo que un ingreso ya propone para un proveedor sin condición habitual. */
export const CONDICION_POR_DEFECTO: CondicionHabitual = {
  condicion: 'contado',
  plazoDias: null,
  moneda: 'ARS',
}

/** `null` si es lo mismo que no tener ninguna: no hace falta guardarla. */
export function condicionAGuardar(c: CondicionHabitual): CondicionHabitual | null {
  return c.condicion === CONDICION_POR_DEFECTO.condicion &&
    c.moneda === CONDICION_POR_DEFECTO.moneda
    ? null
    : c
}

/** Texto de la condición habitual: habla de los ingresos futuros, no de una fecha. */
export function textoCondicionHabitual(
  condicion: CondicionPago,
  plazoDias: number | null,
): string {
  if (condicion === 'contado') return 'Los ingresos nuevos van a venir como ya pagados.'
  if (plazoDias == null) return 'Los ingresos nuevos van a venir a cuenta, sin vencimiento.'
  return `Los ingresos nuevos van a venir a cuenta, con vencimiento a ${plazoDias} ${plazoDias === 1 ? 'día' : 'días'}.`
}
