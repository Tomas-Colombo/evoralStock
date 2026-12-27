import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import type { CanalVenta } from '@/lib/types/ventas'
import { filtroOrContiene } from '@/lib/utils/patron-like'

/** Una prenda que un cliente devolvió o cambió. */
export interface DevolucionCambioRow {
  tipo: 'devolucion' | 'cambio'
  id_movimiento: string
  /** Cuándo volvió la prenda, no cuándo se vendió. */
  fecha: string
  id_venta: string
  numero_venta: number
  canal: CanalVenta
  cliente: string | null
  producto: string
  sku: string | null
  talle: string | null
  qr_code: string
  para_revisar: boolean
  producto_entregado: string | null
  talle_entregado: string | null
  qr_entregado: string | null
  motivo: string | null
  reintegrado: number
  diferencia_cobrada: number
}

interface PeriodoMovimientos {
  desde: string
  hastaExclusivo: string
  busqueda?: string
}

const COLUMNAS =
  'tipo, id_movimiento, fecha, id_venta, numero_venta, canal, cliente, producto, sku, talle, qr_code, para_revisar, producto_entregado, talle_entregado, qr_entregado, motivo, reintegrado, diferencia_cobrada'

/** Mismas columnas que filtra `rf_resumen_devoluciones_cambios` (00199). */
const COLUMNAS_BUSQUEDA = ['producto', 'sku', 'qr_code', 'producto_entregado', 'qr_entregado']

export async function listDevolucionesCambiosPaginado(
  opts: PeriodoMovimientos & {
    tipo?: DevolucionCambioRow['tipo']
    page: number
    pageSize: number
  },
): Promise<{ rows: DevolucionCambioRow[]; total: number }> {
  const supabase = await createServerClient()
  const from = (opts.page - 1) * opts.pageSize

  let q = supabase
    .from('v_devolucion_cambio')
    .select(COLUMNAS, { count: 'exact' })
    .gte('fecha', opts.desde)
    .lt('fecha', opts.hastaExclusivo)
  if (opts.tipo) q = q.eq('tipo', opts.tipo)
  if (opts.busqueda) q = q.or(filtroOrContiene(COLUMNAS_BUSQUEDA, opts.busqueda))

  const { data, error, count } = await q
    .order('fecha', { ascending: false })
    // Desempate: dos movimientos del mismo instante no deben repetirse entre páginas.
    .order('id_movimiento', { ascending: true })
    .range(from, from + opts.pageSize - 1)
  if (error?.code === 'PGRST103') return { rows: [], total: 0 }
  if (error) throw new Error(`listDevolucionesCambiosPaginado: ${error.message}`)

  return {
    rows: ((data ?? []) as DevolucionCambioRow[]).map((r) => ({
      ...r,
      reintegrado: Number(r.reintegrado),
      diferencia_cobrada: Number(r.diferencia_cobrada),
    })),
    total: count ?? 0,
  }
}

/** Totales del período COMPLETO, no de la página visible. */
export async function resumenDevolucionesCambios(opts: PeriodoMovimientos): Promise<{
  devoluciones: number
  cambios: number
  reintegrado: number
  diferenciaCobrada: number
}> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .rpc('rf_resumen_devoluciones_cambios', {
      p_desde: opts.desde,
      p_hasta_exclusivo: opts.hastaExclusivo,
      p_busqueda: opts.busqueda || null,
    })
    .single<Record<string, number | string>>()
  if (error) throw new Error(`resumenDevolucionesCambios: ${error.message}`)
  return {
    devoluciones: Number(data?.devoluciones ?? 0),
    cambios: Number(data?.cambios ?? 0),
    reintegrado: Number(data?.reintegrado ?? 0),
    diferenciaCobrada: Number(data?.diferencia_cobrada ?? 0),
  }
}
