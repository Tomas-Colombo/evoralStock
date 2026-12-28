import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import { errorDeRpc } from '@/lib/dal/errors'
import type {
  ProductoConDetalle,
  ProductoRow,
  ProductoRowConCategoria,
  ProductoSinCosto,
  TipoIngreso,
} from '@/lib/types/inventario'

/** Default page size for the paginated product listing. */
export const PRODUCTOS_PAGE_SIZE = 50

export type { ProductoSinCosto } from '@/lib/types/inventario'

import type { EstadoActivoFiltro } from '@/lib/utils/estadoActivo'
export type { EstadoActivoFiltro }

export interface ListProductosOpts {
  search?: string
  idCategoria?: string
  soloActivos?: boolean
  estado?: EstadoActivoFiltro
  /** Solo productos sin unidades disponibles. */
  sinStock?: boolean
  /** Solo productos sin precio de venta. */
  sinPrecio?: boolean
  /** Solo productos con alguna unidad disponible desde hace N días o más. */
  diasMinimos?: number | null
  /** 1-based page. Pagination only kicks in when both page & pageSize are set. */
  page?: number
  pageSize?: number
}

/** PostgREST puede serializar `numeric` como string para preservar precisión. */
const num = (v: number | string | null | undefined): number | null =>
  v == null ? null : Number(v)

/** Payload de `sp_listar_productos` (00042). */
interface ListarProductosRpc {
  total: number | string
  rows: Array<
    Omit<ProductoConDetalle, 'costo_vigente' | 'precio_venta' | 'peso_gramos'> & {
      costo_vigente: number | string | null
      precio_venta: number | string | null
      peso_gramos: number | string | null
    }
  >
}

/**
 * Núcleo compartido del listado maestro. Devuelve la página pedida + el
 * total que matchea los filtros (para paginar). Sin `page`/`pageSize` trae
 * todo.
 *
 * UN round-trip (`sp_listar_productos`, 00042). La versión anterior hacía
 * tres en cadena — producto+categoria, después `costo_producto` acotado a
 * los ids, después `item_producto` — y agregaba en memoria. Con las queries
 * ejecutando en ~1ms y cada round-trip costando ~258ms, esa cadena era casi
 * todo el tiempo de la home de Inventario.
 */
async function queryProductos(
  opts?: ListProductosOpts,
): Promise<{ rows: ProductoConDetalle[]; total: number }> {
  const supabase = await createServerClient()
  const paginate = opts?.page != null && opts?.pageSize != null

  const soloActivos =
    opts?.estado !== undefined ? opts.estado === 'activos' : (opts?.soloActivos ?? false)
  const soloBaja = opts?.estado === 'baja'

  const { data, error } = await supabase.rpc('sp_listar_productos', {
    p_search: opts?.search ?? null,
    p_id_categoria: opts?.idCategoria ?? null,
    p_solo_activos: soloActivos,
    p_limit: paginate ? opts!.pageSize! : null,
    p_offset: paginate ? (opts!.page! - 1) * opts!.pageSize! : 0,
    p_solo_baja: soloBaja,
    p_sin_stock: opts?.sinStock ?? false,
    p_dias_minimos: opts?.diasMinimos ?? null,
    p_sin_precio: opts?.sinPrecio ?? false,
  })
  if (error) throw new Error(`listProductosConDetalle: ${error.message}`)

  const payload = (data ?? { total: 0, rows: [] }) as ListarProductosRpc
  const rows: ProductoConDetalle[] = (payload.rows ?? []).map((r) => ({
    ...r,
    precio_venta: num(r.precio_venta),
    costo_vigente: num(r.costo_vigente),
    peso_gramos: num(r.peso_gramos),
  }))

  return { rows, total: paginate ? Number(payload.total ?? 0) : rows.length }
}

/**
 * Listado maestro de productos con costo vigente + categoría + stock (todo).
 *
 * Un solo round-trip (ver `queryProductos`). Para la vista paginada usar
 * `listProductosConDetallePaginado` — esta trae la tabla completa y es la que
 * consumen los pickers/dashboard que necesitan todos los productos.
 */
export async function listProductosConDetalle(
  opts?: Omit<ListProductosOpts, 'page' | 'pageSize'>,
): Promise<ProductoConDetalle[]> {
  const { rows } = await queryProductos(opts)
  return rows
}

/**
 * Variante paginada del listado maestro: trae solo `pageSize` filas y el
 * total de coincidencias, para no cargar toda la tabla en la vista de lista.
 */
export async function listProductosConDetallePaginado(opts: {
  search?: string
  idCategoria?: string
  soloActivos?: boolean
  estado?: EstadoActivoFiltro
  page: number
  pageSize: number
}): Promise<{ rows: ProductoConDetalle[]; total: number }> {
  return queryProductos(opts)
}

import { omitirCostoProducto } from '@/lib/inventario/dominio/proyeccion-costos'
export { omitirCostoProducto }

/**
 * Variante del listado maestro sin costo vigente ni margen.
 * Para Server Components cuyas vistas cliente no muestran ni consumen costo.
 */
export async function listProductosSinCosto(
  opts?: Omit<ListProductosOpts, 'page' | 'pageSize'>,
): Promise<ProductoSinCosto[]> {
  const { rows } = await queryProductos(opts)
  return rows.map(omitirCostoProducto)
}

/**
 * Variante paginada sin costo ni margen para la tabla de inventario cuando
 * no se deben exponer costos al cliente.
 */
export async function listProductosSinCostoPaginado(opts: {
  search?: string
  idCategoria?: string
  soloActivos?: boolean
  estado?: EstadoActivoFiltro
  sinStock?: boolean
  sinPrecio?: boolean
  diasMinimos?: number | null
  page: number
  pageSize: number
}): Promise<{ rows: ProductoSinCosto[]; total: number }> {
  const { rows, total } = await queryProductos(opts)
  return {
    rows: rows.map(omitirCostoProducto),
    total,
  }
}

/**
 * Cifras rápidas del módulo (KPIs de la home) sin cargar toda la tabla
 * hidratada: 2 queries de columnas mínimas (producto: id+stock_minimo;
 * item_producto: solo los `disponible`), agregadas en memoria. Reemplaza el
 * `listProductosConDetalle()` completo, que traía costos + categoría + todos
 * los items solo para estos totales.
 */
export async function getInventarioResumen(): Promise<{
  productosActivos: number
  stockDisponibleTotal: number
  productosBajoMinimo: number
}> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_inventario_resumen').single<{
    productos_activos: number
    stock_disponible_total: number
    productos_bajo_minimo: number
  }>()
  if (error) throw new Error(`getInventarioResumen: ${error.message}`)

  return {
    productosActivos: data?.productos_activos ?? 0,
    stockDisponibleTotal: data?.stock_disponible_total ?? 0,
    productosBajoMinimo: data?.productos_bajo_minimo ?? 0,
  }
}

/** Fila mínima para el buscador con sugerencias (solo nombre + SKU). */
export interface ProductoBuscadorItem {
  id_producto: string
  nombre: string
  sku: string | null
}

/**
 * Catálogo liviano para el buscador con autocompletado: trae SOLO id/nombre/sku
 * de los productos activos. A diferencia de `listProductosConDetalle`, no
 * hidrata costos ni stock (esas 2 queries extra no hacen falta para sugerir),
 * así que es barata aunque el catálogo sea grande.
 */
export async function listProductosParaBuscador(
  estado: EstadoActivoFiltro = 'activos',
): Promise<ProductoBuscadorItem[]> {
  const supabase = await createServerClient()
  const todos: ProductoBuscadorItem[] = []
  const lote = 1000
  let offset = 0

  while (true) {
    let query = supabase.from('producto').select('id_producto, nombre, sku')
    if (estado === 'activos') query = query.eq('activo', true)
    else if (estado === 'baja') query = query.eq('activo', false)
    const { data, error } = await query
      .order('nombre', { ascending: true })
      .order('id_producto', { ascending: true })
      .range(offset, offset + lote - 1)
    if (error) throw new Error(`listProductosParaBuscador: ${error.message}`)
    const rows = (data ?? []) as ProductoBuscadorItem[]
    todos.push(...rows)
    if (rows.length < lote) break
    offset += lote
  }

  return todos
}

export async function getProducto(id: string): Promise<ProductoRow | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('producto').select('*').eq('id_producto', id).maybeSingle()
  if (error) throw new Error(`getProducto: ${error.message}`)
  if (!data) return null
  const row = data as ProductoRow & { peso_gramos: number | string | null }
  return { ...row, peso_gramos: num(row.peso_gramos) }
}

/**
 * Producto con su categoría (incluyendo `talles`), usado al buscar por
 * `id_producto` en los pickers de venta, reserva y consignación.
 */
export async function getProductoConCategoria(
  id: string,
): Promise<ProductoRowConCategoria | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('producto')
    .select('*, categoria:categoria(id_categoria, nombre, talles)')
    .eq('id_producto', id)
    .maybeSingle()
  if (error) throw new Error(`getProductoConCategoria: ${error.message}`)
  return (data ?? null) as ProductoRowConCategoria | null
}

/**
 * Busca un producto por su SKU exacto (scope-eado al tenant por RLS). Se usa
 * en el fallback de búsqueda manual sin escáner: el vendedor tipea el SKU
 * corto (ej: REM-0007) impreso/anotado y llega al producto.
 */
export async function findProductoBySku(
  sku: string,
): Promise<ProductoRowConCategoria | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('producto')
    .select('*, categoria:categoria(id_categoria, nombre, talles)')
    .eq('sku', sku)
    .maybeSingle()
  if (error) throw new Error(`findProductoBySku: ${error.message}`)
  return (data ?? null) as ProductoRowConCategoria | null
}

/**
 * Alta atómica de producto con costo inicial opcional y stock inicial opcional
 * (`sp_crear_producto_completo`).
 */
export async function spCrearProductoCompleto(input: {
  idCategoria: string
  nombre: string
  sku?: string | null
  stockMinimo?: number
  descripcion?: string | null
  pesoGramos?: number | null
  costoInicial?: number | null
  moneda?: string | null
  costoOriginalUsd?: number | null
  cotizacionAplicada?: number | null
  cotizacionFechaValor?: string | null
  idProveedor?: string | null
  tipoIngreso?: TipoIngreso
  stock?: Array<{ talle: string | null; cantidad: number }>
  ip?: string | null
  condicionPago?: string | null
  plazoDias?: number | null
}): Promise<{ idProducto: string; itemsCreados: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_crear_producto_completo', {
    p_id_categoria: input.idCategoria,
    p_nombre: input.nombre,
    p_sku: input.sku ?? null,
    p_stock_minimo: input.stockMinimo ?? 0,
    p_descripcion: input.descripcion ?? null,
    p_peso_gramos: input.pesoGramos ?? null,
    p_costo_inicial: input.costoInicial ?? null,
    p_moneda: input.moneda ?? null,
    p_costo_original_usd: input.costoOriginalUsd ?? null,
    p_cotizacion_aplicada: input.cotizacionAplicada ?? null,
    p_cotizacion_fecha_valor: input.cotizacionFechaValor ?? null,
    p_id_proveedor: input.idProveedor ?? null,
    p_tipo_ingreso: input.tipoIngreso ?? 'compra',
    p_stock: input.stock ?? [],
    p_ip: input.ip ?? null,
    p_condicion: input.condicionPago ?? null,
    p_plazo_dias: input.plazoDias ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_crear_producto_completo', error))
  const r = (data ?? {}) as { id_producto?: string; items_creados?: number }
  return {
    idProducto: r.id_producto ?? '',
    itemsCreados: Number(r.items_creados ?? 0),
  }
}

/**
 * Setea un nuevo costo vigente. Cierra el anterior automáticamente
 * (sp_set_costo_producto lo resuelve).
 */
export async function spSetCostoProducto(input: {
  idProducto: string
  costo: number
  moneda?: string
  motivo?: string | null
  ip?: string | null
  costoOriginalUsd?: number | null
  cotizacionAplicada?: number | null
  cotizacionFechaValor?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<string> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_set_costo_producto', {
    p_id_producto: input.idProducto,
    p_costo: input.costo,
    p_moneda: input.moneda ?? 'ARS',
    p_motivo: input.motivo ?? null,
    p_ip: input.ip ?? null,
    p_costo_original_usd: input.costoOriginalUsd ?? null,
    p_cotizacion_aplicada: input.cotizacionAplicada ?? null,
    p_cotizacion_fecha_valor: input.cotizacionFechaValor ?? null,
    p_actualizar_precio: input.actualizarPrecio ?? false,
    p_huella_precios: input.huellaPrecios ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_set_costo_producto', error))
  return data as string
}

/** Update simple de metadatos (no toca costo ni activo). */
export async function updateProducto(
  id: string,
  patch: {
    nombre?: string
    sku?: string | null
    descripcion?: string | null
    stock_minimo?: number
    id_categoria?: string
    es_nuevo?: boolean
    peso_gramos?: number | null
  },
): Promise<void> {
  const supabase = await createServerClient()
  const { error } = await supabase.from('producto').update(patch).eq('id_producto', id)
  if (error) throw new Error(`updateProducto: ${error.message}`)
}

export async function spSetProductoActivo(input: {
  idProducto: string
  activo: boolean
  motivoStock?: 'perdida' | 'error_carga' | null
  unidadesEsperadas?: number | null
  ip?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<{ activo: boolean; unidades_dadas_de_baja: number; costo_revaluado: boolean }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_set_producto_activo', {
    p_id_producto: input.idProducto,
    p_activo: input.activo,
    p_motivo_stock: input.motivoStock ?? null,
    p_unidades_esperadas: input.unidadesEsperadas ?? null,
    p_ip: input.ip ?? null,
    p_actualizar_precio: input.actualizarPrecio ?? false,
    p_huella_precios: input.huellaPrecios ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_set_producto_activo', error))
  const res = (data ?? {}) as {
    activo?: boolean
    unidades_dadas_de_baja?: number
    costo_revaluado?: boolean
  }
  return {
    activo: Boolean(res.activo),
    unidades_dadas_de_baja: Number(res.unidades_dadas_de_baja ?? 0),
    costo_revaluado: Boolean(res.costo_revaluado),
  }
}
