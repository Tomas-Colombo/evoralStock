import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import { createServerClient } from '@/lib/dal/supabase'
import type { FiltroControlPrecios } from '@/lib/precios/dominio/motivo-precio'
import type {
  ControlPreciosRow,
  DescuentoDisponible,
  FormaPago,
  MedioPagoRecargo,
  PreciosResumen,
  ProductoConPrecioStatus,
  ResumenAplicarPreciosFiltrados,
  SnapshotPrecio,
} from '@/lib/types/precios'

/**
 * Snapshot de precio para una venta. RPC `sp_calcular_precio_venta_snapshot`
 * aplica los descuentos ELEGIDOS (`idsDescuentos`) que sean válidos para el
 * producto + el recargo por forma de pago. NO persiste — solo calcula.
 *
 * Los ids se pasan "todos juntos" a propósito: el SP valida cada uno contra
 * el producto (alcance + vigencia) e ignora los que no aplican, así el
 * caller no tiene que saber qué descuento pega en qué producto.
 */
export async function calcularSnapshotPrecio(input: {
  idProducto: string
  formaPago?: FormaPago
  idsDescuentos?: string[]
  /**
   * Quién financia (00064). Define QUÉ recargo por cuotas aplica. Omitirlo
   * resuelve contra el comodín, que es el comportamiento anterior a 00063.
   */
  idCuentaDestino?: string | null
  medio?: MedioPagoRecargo | null
  propia?: boolean
}): Promise<SnapshotPrecio> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_calcular_precio_venta_snapshot', {
    p_id_producto: input.idProducto,
    p_forma_pago: input.formaPago ?? 'efectivo',
    p_ids_descuentos: input.idsDescuentos ?? [],
    p_id_cuenta_destino: input.idCuentaDestino ?? null,
    p_medio: input.medio ?? null,
    p_propia: input.propia ?? false,
  })
  if (error) throw new Error(`sp_calcular_precio_venta_snapshot: ${error.message}`)
  return data as SnapshotPrecio
}

/**
 * Descuentos vigentes que aplican a cada producto del carrito. La UI los
 * agrupa: alcance='producto' se ofrece por fila; global/categoría/proveedor
 * en el panel lateral. Un round-trip para todo el carrito.
 */
export async function listDescuentosDisponiblesVenta(
  idsProductos: string[],
): Promise<DescuentoDisponible[]> {
  if (idsProductos.length === 0) return []
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_descuentos_disponibles_venta', {
    p_ids_productos: idsProductos,
  })
  if (error) throw new Error(`sp_descuentos_disponibles_venta: ${error.message}`)
  return ((data ?? []) as Array<DescuentoDisponible & { valor: number | string }>).map((r) => ({
    id_producto: r.id_producto,
    id_regla: r.id_regla,
    nombre: r.nombre,
    alcance: r.alcance,
    tipo_valor: r.tipo_valor,
    valor: Number(r.valor),
    acumulable: r.acumulable,
  }))
}

/**
 * Recalcula (persiste) `precio_venta` de UN producto aplicando la regla
 * de margen resuelta contra el costo vigente. Devuelve el nuevo precio
 * o null si no hay costo vigente.
 */
export async function spRecalcularPrecioVenta(idProducto: string): Promise<number | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_recalcular_precio_venta', {
    p_id_producto: idProducto,
  })
  if (error) throw new Error(errorDeRpc('sp_recalcular_precio_venta', error))
  return data === null ? null : Number(data)
}

/**
 * Recalcula múltiples productos en UN round-trip (`sp_recalcular_precios_batch`,
 * 00040). Devuelve mapa id → precio nuevo (null si no se pudo).
 *
 * El loop vive ahora en Postgres: recorre `p_ids` en orden (la auditoría
 * sigue quedando ordenada, que era el motivo del loop serial original) y
 * aísla cada producto en su propio subbloque, así un fallo devuelve null
 * para ese id sin abortar el resto. Antes esto era un round-trip por id:
 * 35 productos = ~10s.
 */
export async function spRecalcularBatch(ids: string[]): Promise<Record<string, number | null>> {
  if (ids.length === 0) return {}

  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_recalcular_precios_batch', {
    p_ids: ids,
  })
  if (error) throw new Error(errorDeRpc('sp_recalcular_precios_batch', error))

  const out: Record<string, number | null> = {}
  for (const row of (data ?? []) as Array<{ id_producto: string; precio: number | null }>) {
    out[row.id_producto] = row.precio == null ? null : Number(row.precio)
  }
  return out
}

/** Forma cruda que devuelve `sp_control_de_precios` (numerics como number|string). */
interface ControlDePreciosRpcRow {
  id_producto: string
  id_categoria: string | null
  nombre: string
  sku: string | null
  categoria_nombre: string | null
  costo_vigente: number | string | null
  precio_venta: number | string | null
  precio_venta_resuelto_at: string | null
  precio_venta_desactualizado: boolean
  regla_margen_nombre: string | null
  id_regla_margen_resuelta: string | null
  precio_proyectado: number | string | null
  diferencia_pct: number | string | null
}

/** PostgREST puede serializar `numeric` como string para preservar precisión. */
const num = (v: number | string | null): number | null => (v == null ? null : Number(v))

/**
 * Costo vigente y precio de venta de un producto (columnas explícitas).
 * Sin `ver_costos`, el costo se devuelve nulo.
 */
export async function getCostoYPrecioProducto(
  idProducto: string,
  puedeVerCostos: boolean,
): Promise<{ costo: number | null; precio: number | null }> {
  const supabase = await createServerClient()
  const [prodRes, costoRes] = await Promise.all([
    supabase
      .from('producto')
      .select('id_producto, precio_venta')
      .eq('id_producto', idProducto)
      .eq('activo', true)
      .maybeSingle<{ id_producto: string; precio_venta: number | string | null }>(),
    puedeVerCostos
      ? supabase
          .from('costo_producto')
          .select('costo')
          .eq('id_producto', idProducto)
          .is('vigente_hasta', null)
          .maybeSingle<{ costo: number | string | null }>()
      : Promise.resolve({ data: null, error: null }),
  ])

  if (prodRes.error) throw new Error(`getCostoYPrecioProducto: ${prodRes.error.message}`)
  if (costoRes.error) throw new Error(`getCostoYPrecioProducto: ${costoRes.error.message}`)

  return {
    costo: puedeVerCostos ? num(costoRes.data?.costo ?? null) : null,
    precio: num(prodRes.data?.precio_venta ?? null),
  }
}

/**
 * Contadores del home de Precios. El home NO usa `precio_proyectado`, así
 * que no tiene por qué pagar la proyección de todo el catálogo: una
 * agregación (`sp_precios_resumen`, 00040) alcanza y sale en un round-trip.
 */
export async function getPreciosResumen(): Promise<PreciosResumen> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .rpc('sp_precios_resumen')
    .single<{
      productos_activos: number
      desactualizados: number
      sin_precio: number
      con_regla: number
    }>()
  if (error) throw new Error(`getPreciosResumen: ${error.message}`)

  return {
    productosActivos: data?.productos_activos ?? 0,
    desactualizados: data?.desactualizados ?? 0,
    sinPrecio: data?.sin_precio ?? 0,
    conRegla: data?.con_regla ?? 0,
  }
}

interface ControlPreciosRpcRow extends ControlDePreciosRpcRow {
  estado: ControlPreciosRow['estado']
  motivo: ControlPreciosRow['motivo']
  tipo: ControlPreciosRow['tipo']
  total_count: number | string
}

export async function listControlPreciosPaginado(opts: {
  q?: string
  idProducto?: string | null
  idCategoria?: string | null
  idRegla?: string | null
  filtro?: FiltroControlPrecios
  pagina?: number
  tamano?: number
}): Promise<{ rows: ControlPreciosRow[]; total: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_control_precios', {
    p_q: opts.q?.trim() || null,
    p_id_producto: opts.idProducto ?? null,
    p_id_categoria: opts.idCategoria ?? null,
    p_id_regla: opts.idRegla ?? null,
    p_filtro: opts.filtro ?? 'pendientes',
    p_pagina: opts.pagina ?? 1,
    p_tamano: opts.tamano ?? 50,
  })
  if (error) throw new Error(errorDeRpc('rf_control_precios', error))

  const rows = (data ?? []) as ControlPreciosRpcRow[]
  const total = rows.length > 0 ? Number(rows[0].total_count) : 0
  return {
    rows: rows.map((r) => ({
      id_producto: r.id_producto,
      id_categoria: r.id_categoria,
      nombre: r.nombre,
      sku: r.sku,
      categoria_nombre: r.categoria_nombre,
      costo_vigente: num(r.costo_vigente),
      precio_venta: num(r.precio_venta),
      precio_venta_resuelto_at: r.precio_venta_resuelto_at,
      precio_venta_desactualizado: r.precio_venta_desactualizado,
      regla_margen_nombre: r.regla_margen_nombre,
      id_regla_margen_resuelta: r.id_regla_margen_resuelta,
      precio_proyectado: num(r.precio_proyectado),
      diferencia_pct: num(r.diferencia_pct),
      estado: r.estado,
      motivo: r.motivo,
      tipo: r.tipo,
    })),
    total,
  }
}

export async function getResumenAplicarPreciosFiltrados(opts: {
  q?: string
  idProducto?: string | null
  idCategoria?: string | null
  idRegla?: string | null
  filtro?: FiltroControlPrecios
}): Promise<ResumenAplicarPreciosFiltrados> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .rpc('rf_resumen_aplicar_precios_filtrados', {
      p_q: opts.q?.trim() || null,
      p_id_producto: opts.idProducto ?? null,
      p_id_categoria: opts.idCategoria ?? null,
      p_id_regla: opts.idRegla ?? null,
      p_filtro: opts.filtro ?? 'pendientes',
    })
    .single<{
      total_pendientes: number
      suben: number
      bajan: number
      primer_precio: number
      sin_cambio_regla_o_costo: number
      huella: string
    }>()
  if (error) throw new Error(errorDeRpc('rf_resumen_aplicar_precios_filtrados', error))
  return {
    total_pendientes: data?.total_pendientes ?? 0,
    suben: data?.suben ?? 0,
    bajan: data?.bajan ?? 0,
    primer_precio: data?.primer_precio ?? 0,
    sin_cambio_regla_o_costo: data?.sin_cambio_regla_o_costo ?? 0,
    huella: data?.huella ?? '',
  }
}

export async function spAplicarPreciosFiltrados(opts: {
  q?: string
  idProducto?: string | null
  idCategoria?: string | null
  idRegla?: string | null
  filtro?: FiltroControlPrecios
  huella: string
}): Promise<number> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_aplicar_precios_filtrados', {
    p_q: opts.q?.trim() || null,
    p_id_producto: opts.idProducto ?? null,
    p_id_categoria: opts.idCategoria ?? null,
    p_id_regla: opts.idRegla ?? null,
    p_filtro: opts.filtro ?? 'pendientes',
    p_huella: opts.huella,
  })
  if (error) throw new Error(errorDeRpc('sp_aplicar_precios_filtrados', error))
  return Number(data ?? 0)
}
