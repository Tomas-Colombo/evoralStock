import type { ClienteRow } from './clientes'

export type EstadoReserva = 'activa' | 'cancelada' | 'vencida' | 'convertida_venta'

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
