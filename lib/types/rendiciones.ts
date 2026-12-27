/**
 * Tipos TS para rendiciones y gastos (Etapa 7). Contra 00026/00027.
 */

export type EstadoRendicion = 'pendiente' | 'pagada'

export const ESTADO_RENDICION_LABEL: Record<EstadoRendicion, string> = {
  pendiente: 'Pendiente de pago',
  pagada: 'Pagada',
}
// Color del Badge por estado. Vive junto a la etiqueta porque el listado y
// el detalle tenían cada uno su copia y podían divergir.
export const ESTADO_RENDICION_VARIANT: Record<EstadoRendicion, 'success' | 'warning'> = {
  pendiente: 'warning',
  pagada: 'success',
}

export interface RendicionProveedorRow {
  id_rendicion: string
  id_tenant: string
  id_proveedor: string
  id_usuario_alta: string | null
  fecha_generacion: string
  periodo_desde: string | null
  periodo_hasta: string | null
  monto_total: number
  cantidad_lineas: number
  estado: EstadoRendicion
  fecha_pago: string | null
  observaciones: string | null
  created_at: string
  updated_at: string
}

export interface RendicionConResumen extends RendicionProveedorRow {
  proveedor: { id_proveedor: string; nombre: string; telefono: string | null } | null
}

/** Fila de la preview antes de generar la rendición. */
export interface PreviewLineaRendicion {
  id_detalle_venta: string
  id_venta: string
  fecha: string
  producto_nombre: string
  producto_sku: string | null
  qr_code: string
  precio_venta: number
  costo_snapshot: number | null
  monto_proveedor: number | null
  cliente_nombre: string | null
}

export interface RendicionConDetalle extends RendicionProveedorRow {
  proveedor: { id_proveedor: string; nombre: string; telefono: string | null } | null
  lineas: PreviewLineaRendicion[]  // mismas columnas que preview, reutilizamos shape
}
