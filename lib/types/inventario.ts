/**
 * Tipos TS mantenidos a mano contra `supabase/migrations/00010-00016_*.sql`.
 * Reglas:
 *  - snake_case en propiedades = mismos nombres que las columnas DB
 *    (evita mapper hasta que Etapa siguiente lo justifique).
 *  - Todos los tipos son *rows* (lo que devuelve Supabase `.select()`).
 *  - `*Insert` son los payloads que Supabase espera para `.insert()`,
 *    marcando opcionales los campos con default en DB.
 *  - Si cambia una migración, ACTUALIZAR ACÁ EN EL MISMO COMMIT.
 */

// ─── Enums ──────────────────────────────────────────────────────────

export type EstadoItem =
  | 'disponible'
  | 'reservado'
  | 'vendido'
  | 'devuelto'
  | 'devuelto_cliente'
  | 'baja'
  | 'en_revendedora'

// Etiqueta y color del Badge por estado del ítem físico. Antes el buscador y
// la ficha tenían cada uno su copia.
export const ESTADO_ITEM_LABEL: Record<EstadoItem, string> = {
  disponible: 'Disponible',
  reservado: 'Reservado',
  vendido: 'Vendido',
  devuelto: 'Devuelto',
  devuelto_cliente: 'Devuelto por cliente',
  baja: 'Dado de baja',
  en_revendedora: 'En revendedor',
}

export const ESTADO_ITEM_VARIANT: Record<EstadoItem, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  disponible: 'success',
  reservado: 'info',
  vendido: 'info',
  devuelto: 'neutral',
  devuelto_cliente: 'warning',
  baja: 'danger',
  en_revendedora: 'warning',
}

export const TIPOS_INGRESO = ['compra', 'consignacion'] as const
export type TipoIngreso = (typeof TIPOS_INGRESO)[number]

export const TIPOS_PROVEEDOR = ['mayorista', 'particular', 'consignatario'] as const
export type TipoProveedor = (typeof TIPOS_PROVEEDOR)[number]

export type TipoMovimientoItem =
  | 'alta'
  | 'venta'
  | 'reserva'
  | 'liberacion'
  | 'consignacion'
  | 'devolucion'
  | 'ajuste'
  | 'baja'

// ─── Row types ──────────────────────────────────────────────────────

export interface CategoriaRow {
  id_categoria: string
  id_tenant: string
  nombre: string
  descripcion: string | null
  activa: boolean
  // 00032: talles/medidas propios de la categoría (ej: ['S','M','L','XL']).
  talles: string[]
  // 00167: habilita carga de peso (g) y cálculo de costo por peso.
  lleva_peso: boolean
  created_at: string
  updated_at: string
}

export interface ProveedorRow {
  id_proveedor: string
  id_tenant: string
  nombre: string
  tipo: TipoProveedor
  telefono: string | null
  email: string | null
  cuit: string | null
  dias_rotacion: number | null
  notas: string | null
  activo: boolean
  created_at: string
  updated_at: string
}

export interface ProductoRow {
  id_producto: string
  id_tenant: string
  id_categoria: string
  sku: string | null
  nombre: string
  descripcion: string | null
  stock_minimo: number
  // 00167: peso opcional en gramos (solo UI/cálculo, no es dinero).
  peso_gramos: number | null
  activo: boolean
  // 00031: creado automáticamente desde import de remito PDF (revisar).
  es_nuevo: boolean
  // Etapa 4: precio de venta fijado por sp_recalcular_precio_venta.
  precio_venta: number | null
  id_regla_margen_aplicada: string | null
  precio_venta_resuelto_at: string | null
  precio_venta_desactualizado: boolean
  created_at: string
  updated_at: string
}

export interface CostoProductoRow {
  id_costo: string
  id_tenant: string
  id_producto: string
  costo: number
  moneda: string
  vigente_desde: string
  vigente_hasta: string | null
  id_usuario_alta: string | null
  motivo: string | null
  created_at: string
}

export interface IngresoMercaderiaRow {
  id_ingreso: string
  id_tenant: string
  // 00037: opcional — null = ingreso sin proveedor (producción propia, oferta).
  id_proveedor: string | null
  tipo_ingreso: TipoIngreso
  fecha: string
  numero_remito: string | null
  // 00190: parte de factura/remito (>= 1).
  numero_parte: number
  pdf_url: string | null
  observaciones: string | null
  confirmado: boolean
  // 00035: cancelación/reversión del ingreso (null = vigente).
  cancelado_at: string | null
  motivo_cancelacion: string | null
  id_usuario_alta: string | null
  condicion_pago?: 'contado' | 'cuenta_corriente'
  moneda?: 'ARS' | 'USD' | null
  fecha_vencimiento?: string | null
  created_at: string
  updated_at: string
}

export interface IngresoMercaderiaDetalleRow {
  id_detalle: string
  id_tenant: string
  id_ingreso: string
  id_producto: string
  cantidad: number
  costo_unitario?: number | null | null
  costo_original_usd?: number | null
  // 00032: talle de la línea; se copia a cada item al confirmar.
  talle: string | null
  created_at: string
}

export interface ItemProductoRow {
  id_item: string
  id_tenant: string
  id_producto: string
  id_ingreso: string | null
  id_ingreso_detalle: string | null
  qr_code: string
  codigo_ean: string
  estado_item: EstadoItem
  // 00032: talle de la unidad; null = producto sin talle.
  talle: string | null
  costo_ingreso: number | null
  tipo_ingreso: TipoIngreso
  fecha_ingreso: string
  fecha_venta: string | null
  fecha_devolucion: string | null
  created_at: string
  updated_at: string
}

export interface MovimientoItemRow {
  id_movimiento: string
  id_tenant: string
  id_item: string
  tipo_movimiento: TipoMovimientoItem | string
  estado_desde: EstadoItem | null
  estado_hasta: EstadoItem
  referencia_tipo: string | null
  referencia_id: string | null
  diferencia: Record<string, unknown> | null
  id_usuario: string | null
  ts: string
}

// ─── Insert payloads ────────────────────────────────────────────────

export interface CategoriaInsert {
  id_tenant: string
  nombre: string
  descripcion?: string | null
  activa?: boolean
  talles?: string[]
  lleva_peso?: boolean
}

export interface ProveedorInsert {
  id_tenant: string
  nombre: string
  tipo?: TipoProveedor
  telefono?: string | null
  email?: string | null
  cuit?: string | null
  dias_rotacion?: number | null
  notas?: string | null
  activo?: boolean
}

export interface IngresoMercaderiaInsert {
  id_tenant: string
  // 00037: opcional — null = ingreso sin proveedor.
  id_proveedor?: string | null
  tipo_ingreso: TipoIngreso
  fecha?: string
  numero_remito?: string | null
  numero_parte?: number
  pdf_url?: string | null
  observaciones?: string | null
  id_usuario_alta?: string | null
}

export interface IngresoMercaderiaDetalleInsert {
  id_tenant: string
  id_ingreso: string
  id_producto: string
  cantidad: number
  costo_unitario?: number | null
  talle?: string | null
}

// ─── Domain view models (agregados que la UI necesita frecuentemente) ─

export interface CostoProductoVigente {
  costo: number
  moneda: 'ARS' | 'USD'
  costoOriginalUsd: number | null
  cotizacionAplicada: number | null
  cotizacionFechaValor: string | null
}

/** Producto + su costo vigente + su categoría (lo que muestra el listado maestro). */
export interface ProductoConDetalle extends ProductoRow {
  categoria: Pick<CategoriaRow, 'id_categoria' | 'nombre' | 'lleva_peso'> | null
  costo_vigente: number | null
  moneda_vigente: string | null
  stock_disponible: number
  stock_total: number
  /** Días de la unidad disponible más vieja; null si no hay disponibles. */
  dias_en_stock?: number | null
  /** Unidades que cumplen el filtro de antigüedad; null si no se filtró. */
  stock_antiguo?: number | null
}

/** Producto con detalle omitiendo claves sensibles de costo y margen. */
export type ProductoSinCosto = Omit<
  ProductoConDetalle,
  'costo_vigente' | 'moneda_vigente' | 'id_regla_margen_aplicada'
>

/** Item + producto + categoría — vista para la ficha /inventario/ficha/[qr]. */
export interface ItemConProducto extends ItemProductoRow {
  producto: Pick<ProductoRow, 'id_producto' | 'nombre' | 'sku'> & {
    categoria: Pick<CategoriaRow, 'id_categoria' | 'nombre'> | null
  }
  proveedor: Pick<ProveedorRow, 'id_proveedor' | 'nombre' | 'telefono'> | null
  movimientos: MovimientoItemRow[]
}

/** Producto con su categoría (usado en lookup y resolución de códigos). */
export type ProductoRowConCategoria = ProductoRow & {
  categoria: { id_categoria: string; nombre: string; talles: string[] } | null
}

/** Resultado de resolver un código escaneado o tipeado (QR, EAN, SKU o nombre). */
export type CodigoResuelto =
  | { tipo: 'item'; item: ItemProductoRow }
  | { tipo: 'producto'; producto: ProductoRowConCategoria; talle: string | null }

/** Ingreso + proveedor + suma de líneas para el listado de ingresos. */
export interface IngresoConResumen extends IngresoMercaderiaRow {
  proveedor: Pick<ProveedorRow, 'id_proveedor' | 'nombre'> | null
  total_lineas: number
  total_cantidad: number
  total_costo: number | null
  costo_pendiente?: boolean
}
