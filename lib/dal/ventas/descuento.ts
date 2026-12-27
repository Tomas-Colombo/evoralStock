import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import type { CanalVenta } from '@/lib/types/ventas'
import { filtroOrContiene } from '@/lib/utils/patron-like'

/** Una prenda vendida con al menos un descuento. */
export interface LineaConDescuentoRow {
  id_detalle_venta: string
  fecha: string
  id_venta: string
  numero_venta: number
  canal: CanalVenta
  cliente: string | null
  /** `null` si quien mira no puede leer los usuarios. */
  vendedor: string | null
  producto: string
  talle: string | null
  qr_code: string
  /** Precio de lista del día de la venta, no el de hoy. */
  precio_lista: number
  descuento: number
  /** Sin el recargo por cuotas. */
  precio_final: number
  nombres_descuentos: string[]
}

export interface DescuentoOtorgado {
  idRegla: string
  nombre: string
  prendas: number
  monto: number
}

interface FiltroDescuentos {
  desde: string
  hastaExclusivo: string
  idVendedor?: string
  busqueda?: string
}

const COLUMNAS =
  'id_detalle_venta, fecha, id_venta, numero_venta, canal, cliente, vendedor, producto, talle, qr_code, precio_lista, descuento, precio_final, nombres_descuentos'

/** Mismas columnas que filtran las funciones de 00200. */
const COLUMNAS_BUSQUEDA = ['producto', 'sku', 'qr_code']

function parametros(opts: FiltroDescuentos) {
  return {
    p_desde: opts.desde,
    p_hasta_exclusivo: opts.hastaExclusivo,
    p_id_vendedor: opts.idVendedor ?? null,
    p_busqueda: opts.busqueda || null,
  }
}

export async function listLineasConDescuentoPaginado(
  opts: FiltroDescuentos & { idRegla?: string; page: number; pageSize: number },
): Promise<{ rows: LineaConDescuentoRow[]; total: number }> {
  const supabase = await createServerClient()
  const from = (opts.page - 1) * opts.pageSize

  let q = supabase
    .from('v_linea_venta_descuento')
    .select(COLUMNAS, { count: 'exact' })
    .gte('fecha', opts.desde)
    .lt('fecha', opts.hastaExclusivo)
    .gt('descuento', 0)
  if (opts.idVendedor) q = q.eq('id_vendedor', opts.idVendedor)
  if (opts.idRegla) q = q.contains('ids_descuentos', [opts.idRegla])
  if (opts.busqueda) q = q.or(filtroOrContiene(COLUMNAS_BUSQUEDA, opts.busqueda))

  const { data, error, count } = await q
    .order('fecha', { ascending: false })
    // Desempate: las prendas de una venta comparten fecha y no deben repetirse entre páginas.
    .order('id_detalle_venta', { ascending: true })
    .range(from, from + opts.pageSize - 1)
  if (error?.code === 'PGRST103') return { rows: [], total: 0 }
  if (error) throw new Error(`listLineasConDescuentoPaginado: ${error.message}`)

  return {
    rows: ((data ?? []) as LineaConDescuentoRow[]).map((r) => ({
      ...r,
      precio_lista: Number(r.precio_lista),
      descuento: Number(r.descuento),
      precio_final: Number(r.precio_final),
    })),
    total: count ?? 0,
  }
}

/** Totales del período COMPLETO, no de la página visible. */
export async function resumenDescuentos(opts: FiltroDescuentos): Promise<{
  prendas: number
  prendasConDescuento: number
  aPrecioLista: number
  descuento: number
  vendido: number
  recargo: number
}> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .rpc('rf_resumen_descuentos', parametros(opts))
    .single<Record<string, number | string>>()
  if (error) throw new Error(`resumenDescuentos: ${error.message}`)
  return {
    prendas: Number(data?.prendas ?? 0),
    prendasConDescuento: Number(data?.prendas_con_descuento ?? 0),
    aPrecioLista: Number(data?.a_precio_lista ?? 0),
    descuento: Number(data?.descuento ?? 0),
    vendido: Number(data?.vendido ?? 0),
    recargo: Number(data?.recargo ?? 0),
  }
}

/** Cada descuento usado en el período, del que más se llevó al que menos (tope 100). */
export async function listDescuentosPorRegla(
  opts: FiltroDescuentos,
): Promise<DescuentoOtorgado[]> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_descuentos_por_regla', parametros(opts))
  if (error) throw new Error(`listDescuentosPorRegla: ${error.message}`)
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    idRegla: String(r.id_regla),
    nombre: String(r.nombre ?? 'Descuento sin nombre'),
    prendas: Number(r.prendas),
    monto: Number(r.monto),
  }))
}
