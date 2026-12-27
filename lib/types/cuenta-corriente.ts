import type { Moneda } from './moneda'

export const CONDICIONES_PAGO = ['contado', 'cuenta_corriente'] as const

export type CondicionPago = (typeof CONDICIONES_PAGO)[number]

export const CONDICION_PAGO_LABEL: Record<CondicionPago, string> = {
  contado: 'Contado',
  cuenta_corriente: 'Cuenta corriente',
}

export const MEDIOS_PAGO_PROVEEDOR = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'tarjeta_debito', label: 'Tarjeta de débito' },
  { value: 'tarjeta_credito', label: 'Tarjeta de crédito' },
] as const

export const MEDIO_PAGO_PROVEEDOR_LABEL: Record<string, string> =
  Object.fromEntries(MEDIOS_PAGO_PROVEEDOR.map((m) => [m.value, m.label]))

/** Lo que se propone al cargar mercadería de un proveedor. No obliga a nada. */
export interface CondicionHabitual {
  condicion: CondicionPago
  plazoDias: number | null
  moneda: Moneda
}

export interface ProveedorCondicionPagoRow {
  id_proveedor: string
  id_tenant: string
  condicion_pago: CondicionPago
  plazo_dias: number | null
  moneda: Moneda
  updated_at: string
}

/** Lo vencido con un proveedor en una moneda. */
export interface AlertaProveedorVencido {
  id_proveedor: string
  nombre: string
  moneda: Moneda
  vencimientos: number
  monto_vencido: number
  /** Desde el vencimiento más viejo. */
  dias_vencido: number
}

export type OrigenCargoProveedor = 'ingreso' | 'saldo_inicial'

export interface CargoProveedorRow {
  id_cargo: string
  id_tenant: string
  id_proveedor: string
  origen: OrigenCargoProveedor
  id_ingreso: string | null
  fecha: string
  fecha_vencimiento: string | null
  moneda: Moneda
  total: number
  created_at: string
}

export interface PagoProveedorRow {
  id_pago: string
  id_tenant: string
  id_proveedor: string
  fecha: string
  moneda_deuda: Moneda
  moneda_entrega: Moneda
  monto_entrega: number
  cotizacion: number | null
  monto_aplicado: number
  monto_ars: number
  medio_pago: string
  id_cuenta_destino: string | null
  referencia: string | null
  id_cargo: string | null
  id_operacion: string
  id_usuario: string | null
  created_at: string
  anulado: boolean
  motivo_anulacion: string | null
}

/** Pago con la factura a la que se dirigió (`null` = a cuenta del saldo). */
export interface PagoProveedorConDestino extends PagoProveedorRow {
  destino: {
    origen: OrigenCargoProveedor
    numero_remito: string | null
    numero_parte: number | null
  } | null
}

export interface ResumenCuentaCorrienteMoneda {
  moneda: Moneda
  saldo: number
  vencido: number
  sin_valorizar: number
}

export interface ProveedorCuentaCorrienteResumen {
  id_proveedor: string
  nombre: string
  activo: boolean
  moneda: Moneda
  saldo: number
  vencido: number
  sin_valorizar: number
}

export interface CargoImputadoProveedor {
  id_cargo: string
  id_proveedor: string
  origen: OrigenCargoProveedor
  id_ingreso: string | null
  numero_remito: string | null
  numero_parte: number | null
  fecha: string
  fecha_vencimiento: string | null
  moneda: Moneda
  total: number
  dirigido: number
  a_cuenta: number
  pagado: number
  resta: number
  vencido: boolean
}

export type EstadoCargoProveedor =
  | 'pagado'
  | 'parcial'
  | 'vencido'
  | 'pendiente'
  | 'sin_vencimiento'
  | 'falta_costo'

export type FiltroCuentaCorriente = 'todos' | 'con_deuda' | 'vencidos'

export interface ProveedorCuentaCorrienteAgrupado {
  id_proveedor: string
  nombre: string
  activo: boolean
  saldos: ResumenCuentaCorrienteMoneda[]
}

export interface IngresoSinValorizarProveedor {
  id_ingreso: string
  numero_remito: string | null
  numero_parte: number | null
  fecha: string
  fecha_vencimiento: string | null
  moneda: Moneda | null
}
