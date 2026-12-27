/**
 * Tipos TS mantenidos a mano contra 00020-00023 y 00047.
 */

import type { DesgloseVenta, FormaPago } from './precios'
import type { TipoIngreso } from './inventario'
import type { ClienteRow } from './clientes'
import type { CuentaDestinoRow, DesgloseCostoGuardado, MedioPago } from './cobros'
import type { FinanciacionInput } from './cuotas'

export type EstadoVenta = 'registrada' | 'anulada'
export type CanalVenta = 'local' | 'revendedora' | 'online'
export type EstadoReserva = 'activa' | 'cancelada' | 'vencida' | 'convertida_venta'
export type TipoComprobante = 'factura_a' | 'factura_b' | 'factura_c' | 'remito' | 'ticket'

export const ESTADO_VENTA_LABEL: Record<EstadoVenta, string> = {
  registrada: 'Registrada',
  anulada: 'Anulada',
}
export const CANAL_VENTA_LABEL: Record<CanalVenta, string> = {
  local: 'Local',
  revendedora: 'Revendedor',
  online: 'Online',
}
export const ESTADO_RESERVA_LABEL: Record<EstadoReserva, string> = {
  activa: 'Activa',
  cancelada: 'Cancelada',
  vencida: 'Vencida',
  convertida_venta: 'Convertida en venta',
}
// Color del Badge por estado. Vive junto a la etiqueta porque el listado y
// el detalle tenían cada uno su copia y podían divergir.
export const ESTADO_RESERVA_VARIANT: Record<EstadoReserva, 'success' | 'info' | 'warning' | 'neutral'> = {
  activa: 'success',
  cancelada: 'neutral',
  vencida: 'warning',
  convertida_venta: 'info',
}
export const TIPO_COMPROBANTE_LABEL: Record<TipoComprobante, string> = {
  factura_a: 'Factura A',
  factura_b: 'Factura B',
  factura_c: 'Factura C',
  remito: 'Remito',
  ticket: 'Ticket',
}

// ─── Venta ───────────────────────────────────────────────────────────

export interface VentaRow {
  id_venta: string
  id_tenant: string
  numero: number
  id_cliente: string | null
  id_usuario_alta: string | null
  fecha: string
  forma_pago: FormaPago
  canal: CanalVenta
  id_revendedora: string | null
  total: number
  observaciones: string | null
  estado_venta: EstadoVenta
  fecha_anulacion: string | null
  motivo_anulacion: string | null
  contacto_nombre?: string | null
  contacto_telefono?: string | null
  created_at: string
  updated_at: string
}

export interface DetalleVentaRow {
  id_detalle_venta: string
  id_tenant: string
  id_venta: string
  id_item: string
  id_producto: string
  id_proveedor: string | null
  precio_venta: number
  costo_snapshot: number | null
  monto_proveedor: number | null
  monto_gasto: number
  monto_ganancia: number | null
  tipo_ingreso_snapshot: TipoIngreso
  desglose_reglas: DesgloseVenta
  id_rendicion: string | null
  excluida_rendicion: boolean
  porcentaje_comision_preview: number
  monto_comision: number
  id_liquidacion: string | null
  excluida_liquidacion: boolean
  created_at: string
}

export interface VentaConDetalle extends VentaRow {
  cliente: Pick<ClienteRow, 'id_cliente' | 'nombre' | 'nombre_completo' | 'telefono'> | null
  revendedora?: { id_revendedora: string; nombre: string; apellido: string } | null
  lineas: Array<
    DetalleVentaRow & {
      producto: { id_producto: string; nombre: string; sku: string | null } | null
      item: { qr_code: string; talle: string | null } | null
      devolucion?: { id_devolucion: string } | null
      cambio?: { id_cambio: string; diferencia: number } | null
    }
  >
  comprobantes: ComprobanteRow[]
  pagos: Array<PagoVentaRow & { cuenta: Pick<CuentaDestinoRow, 'id_cuenta_destino' | 'nombre' | 'tipo'> | null }>
}

// ─── Pagos de venta ──────────────────────────────────────────────────

export interface PagoVentaRow {
  id_pago_venta: string
  id_tenant: string
  id_venta: string
  id_cuenta_destino: string
  medio: MedioPago
  monto: number
  /** Cuotas de ESTE pago (00057). Sólo con `tarjeta_credito`. */
  cuotas: number | null
  /** Sólo efectivo: lo que el cliente entregó. */
  monto_recibido: number | null
  /** Columna generada por la DB (`monto_recibido - monto`). */
  vuelto: number | null
  referencia: string | null
  /** Lo que se lleva el procesador. Snapshot: no recalcular al leer. */
  costo_cobro: number
  neto_acreditado: number | null
  fecha_acreditacion: string | null
  /** `{}` en los pagos anteriores a 00057 — normalizar con `desgloseCosto()`. */
  desglose_costo: DesgloseCostoGuardado
  created_at: string
}

/** Un pago tal como lo arma la UI para sp_registrar_venta. */
export interface PagoInput {
  medio: MedioPago
  id_cuenta_destino: string
  monto: number
  /** Requerido con `tarjeta_credito`, prohibido en el resto (lo valida el SP). */
  cuotas?: number | null
  monto_recibido?: number | null
  referencia?: string | null
}

export interface ComprobanteRow {
  id_comprobante: string
  id_tenant: string
  id_venta: string
  tipo: TipoComprobante
  numero: string
  fecha_emision: string
  created_at: string
}

/** Payload que la UI arma para sp_registrar_venta. */
export interface RegistrarVentaInput {
  /** `descuentos`: ids de reglas de descuento elegidas para esa línea. */
  lineas: Array<{ id_item: string; descuentos?: string[] }>
  forma_pago: FormaPago
  canal?: CanalVenta
  id_revendedora?: string | null
  id_cliente?: string | null
  id_reserva?: string | null
  observaciones?: string | null
  /**
   * Cobranza. Vacío/omitido = el SP arma un solo pago por el total contra la
   * cuenta predeterminada. Si viene, la suma DEBE dar el total de la venta.
   */
  pagos?: PagoInput[]
  /**
   * Financiación propia. Si viene, lo que no cubran los `pagos` del día queda
   * como deuda del cliente en `cuota_financiada` — y `id_cliente` pasa a ser
   * obligatorio.
   */
  financiacion?: FinanciacionInput | null
  /**
   * Quién financia esta venta (00064). Define QUÉ recargo por cuotas se aplicó
   * al precificar, y a qué cuenta va el pago cuando no se detalla la cobranza.
   * Omitirlo resuelve el recargo comodín.
   */
  financiador?: FinanciadorInput | null
}

/** Quién financia. Con `propia`, cuenta y medio se ignoran: no hay procesador. */
export interface FinanciadorInput {
  id_cuenta_destino?: string | null
  medio?: MedioPago | null
  propia?: boolean
}

// ─── Reserva ─────────────────────────────────────────────────────────

export interface ReservaRow {
  id_reserva: string
  id_tenant: string
  id_cliente: string | null
  id_usuario_alta: string | null
  fecha: string
  fecha_vencimiento: string
  estado_reserva: EstadoReserva
  fecha_cierre: string | null
  observaciones: string | null
  created_at: string
  updated_at: string
}

export interface DetalleReservaRow {
  id_detalle_reserva: string
  id_tenant: string
  id_reserva: string
  id_item: string
  id_producto: string
  precio_snapshot: number
  estado: EstadoReserva
  created_at: string
}

export interface ReservaConDetalle extends ReservaRow {
  cliente: Pick<ClienteRow, 'id_cliente' | 'nombre' | 'nombre_completo' | 'telefono'> | null
  lineas: Array<
    DetalleReservaRow & {
      producto: { id_producto: string; nombre: string; sku: string | null } | null
      item: { qr_code: string; estado_item: string } | null
    }
  >
}

/**
 * Una reserva activa que está bloqueando unidades de un producto concreto.
 * El carrito de venta la usa para dos cosas: marcar el producto como
 * reservado en el buscador, y saber a qué reserva engancharse si el vendedor
 * lo carga igual.
 */
export interface ReservaDeProducto {
  id_reserva: string
  cliente_nombre: string | null
  fecha_vencimiento: string
  /** Unidades de ESE producto bloqueadas por ESTA reserva. */
  unidades: number
}

// ─── Vista carrito (UI-only) ────────────────────────────────────────

export interface LineaCarrito {
  id_item: string
  /** Necesario para poder repedir otra unidad del mismo producto (cambio de talle). */
  id_producto: string
  qr_code: string
  /** Talle de la unidad concreta; null = producto sin talle. */
  talle: string | null
  producto_nombre: string
  sku: string | null
  categoria_nombre: string | null
  precio_lista: number | null
  precio_final: number | null
  desactualizado: boolean
  desglose: DesgloseVenta
  advertencia: string | null // e.g. "reservado por otro cliente"
}

// ─── Financiación propia (00059) ─────────────────────────────────────

/**
 * Quién asume el riesgo de crédito. Dato explícito, no inferido del medio de
 * pago: un cliente puede pagar 6 cuotas en efectivo (financia el comercio) o
 * con tarjeta en 6 (financia el banco).
 */
export type TipoFinanciacion = 'ninguna' | 'externa' | 'propia'
