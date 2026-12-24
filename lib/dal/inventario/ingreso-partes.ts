import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import type {
  IngresoConResumen,
  IngresoMercaderiaRow,
  TipoIngreso,
} from '@/lib/types/inventario'
import { mapearIngresosConResumen, SELECT_RESUMEN_INGRESO } from './ingreso'

export type IngresoCabecera = Pick<
  IngresoMercaderiaRow,
  | 'id_ingreso'
  | 'id_proveedor'
  | 'tipo_ingreso'
  | 'numero_remito'
  | 'numero_parte'
  | 'confirmado'
  | 'cancelado_at'
  | 'condicion_pago'
  | 'moneda'
  | 'fecha_vencimiento'
>

export async function getIngresoCabecera(idIngreso: string): Promise<IngresoCabecera | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('ingreso_mercaderia')
    .select('id_ingreso, id_proveedor, tipo_ingreso, numero_remito, numero_parte, confirmado, cancelado_at, condicion_pago, moneda, fecha_vencimiento')
    .eq('id_ingreso', idIngreso)
    .maybeSingle<IngresoCabecera>()
  if (error) throw new Error(`getIngresoCabecera: ${error.message}`)
  return data ?? null
}

/**
 * Devuelve el máximo `numero_parte` existente para `(idProveedor, numeroRemito)`
 * incluyendo cancelados, porque el índice único `ingreso_mercaderia_remito_uniq`
 * también los incluye.
 */
export async function getMaxParteRemito(input: {
  idProveedor: string | null
  numeroRemito: string
}): Promise<number> {
  const supabase = await createServerClient()
  let query = supabase
    .from('ingreso_mercaderia')
    .select('numero_parte')
    .eq('numero_remito', input.numeroRemito)
  query = input.idProveedor
    ? query.eq('id_proveedor', input.idProveedor)
    : query.is('id_proveedor', null)
  const { data, error } = await query
    .order('numero_parte', { ascending: false })
    .limit(1)
    .maybeSingle<{ numero_parte: number }>()
  if (error) throw new Error(`getMaxParteRemito: ${error.message}`)
  return data?.numero_parte ?? 0
}

export type IngresoPorRemitoMatch =
  | { estado: 'borrador'; idIngreso: string }
  | {
      estado: 'confirmado'
      idIngreso: string
      idProveedor: string | null
      tipoIngreso: TipoIngreso
      numeroRemito: string
      siguienteParte: number
      condicionPago: 'contado' | 'cuenta_corriente'
      moneda: 'ARS' | 'USD' | null
      fechaVencimiento: string | null
    }

/**
 * Busca si ya existe un ingreso vigente (no cancelado) con el mismo
 * `(idProveedor, numeroRemito)` para avisar en `/inventario/ingresos/nuevo`.
 */
export async function buscarIngresoPorRemito(input: {
  idProveedor: string | null
  numeroRemito: string
}): Promise<IngresoPorRemitoMatch | null> {
  const supabase = await createServerClient()
  let query = supabase
    .from('ingreso_mercaderia')
    .select('id_ingreso, id_proveedor, tipo_ingreso, numero_remito, numero_parte, confirmado, condicion_pago, moneda, fecha_vencimiento')
    .eq('numero_remito', input.numeroRemito)
    .is('cancelado_at', null)
  query = input.idProveedor
    ? query.eq('id_proveedor', input.idProveedor)
    : query.is('id_proveedor', null)
  const { data, error } = await query.order('numero_parte', { ascending: true })
  if (error) throw new Error(`buscarIngresoPorRemito: ${error.message}`)

  const rows = (data ?? []) as Array<{
    id_ingreso: string
    id_proveedor: string | null
    tipo_ingreso: TipoIngreso
    numero_remito: string
    numero_parte: number
    confirmado: boolean
    condicion_pago: 'contado' | 'cuenta_corriente'
    moneda: 'ARS' | 'USD' | null
    fecha_vencimiento: string | null
  }>
  if (rows.length === 0) return null

  const borrador = rows.find((r) => !r.confirmado)
  if (borrador) {
    return { estado: 'borrador', idIngreso: borrador.id_ingreso }
  }

  const primero = rows[0]
  const maxParte = await getMaxParteRemito(input)
  return {
    estado: 'confirmado',
    idIngreso: primero.id_ingreso,
    idProveedor: primero.id_proveedor,
    tipoIngreso: primero.tipo_ingreso,
    numeroRemito: primero.numero_remito,
    siguienteParte: maxParte + 1,
    condicionPago: primero.condicion_pago ?? 'contado',
    moneda: primero.moneda ?? null,
    fechaVencimiento: primero.fecha_vencimiento ?? null,
  }
}

/**
 * Todas las partes vigentes (no canceladas) de una misma factura/remito,
 * ordenadas por `numero_parte` ascendente, usando `SELECT_RESUMEN_INGRESO`.
 */
export async function listPartesDeFactura(input: {
  idProveedor: string | null
  numeroRemito: string
}): Promise<IngresoConResumen[]> {
  const supabase = await createServerClient()
  let query = supabase
    .from('ingreso_mercaderia')
    .select(SELECT_RESUMEN_INGRESO)
    .eq('numero_remito', input.numeroRemito)
    .is('cancelado_at', null)
  query = input.idProveedor
    ? query.eq('id_proveedor', input.idProveedor)
    : query.is('id_proveedor', null)
  const { data, error } = await query
    .order('numero_parte', { ascending: true })
    .order('fecha', { ascending: true })
  if (error) throw new Error(`listPartesDeFactura: ${error.message}`)
  return mapearIngresosConResumen(data)
}
