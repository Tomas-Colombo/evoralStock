import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import type {
  AlertaProveedorVencido,
  FiltroCuentaCorriente,
  ProveedorCuentaCorrienteAgrupado,
  ProveedorCuentaCorrienteResumen,
  ResumenCuentaCorrienteMoneda,
} from '@/lib/types/cuenta-corriente'
import type { Moneda } from '@/lib/types/moneda'

export async function getResumenCuentaCorriente(): Promise<
  ResumenCuentaCorrienteMoneda[]
> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_cta_cte_resumen')

  if (error) {
    throw new Error(`rf_cta_cte_resumen: ${error.message}`)
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    moneda: row.moneda as Moneda,
    saldo: Number(row.saldo),
    vencido: Number(row.vencido),
    sin_valorizar: Number(row.sin_valorizar),
  }))
}

/** Deuda vencida por proveedor y moneda, la más vieja primero (tope 50). */
export async function listAlertasProveedoresVencidos(): Promise<{
  alertas: AlertaProveedorVencido[]
  total: number
}> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_alertas_cta_cte_vencidas')
  if (error) throw new Error(`rf_alertas_cta_cte_vencidas: ${error.message}`)

  const rows = (data ?? []) as Array<Record<string, unknown>>
  return {
    alertas: rows.map((r) => ({
      id_proveedor: String(r.id_proveedor),
      nombre: String(r.nombre),
      moneda: r.moneda as Moneda,
      vencimientos: Number(r.vencimientos),
      monto_vencido: Number(r.monto_vencido),
      dias_vencido: Number(r.dias_vencido),
    })),
    total: rows.length > 0 ? Number(rows[0].total_count) : 0,
  }
}

export async function listProveedoresCuentaCorriente(): Promise<
  ProveedorCuentaCorrienteResumen[]
> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_cta_cte_proveedores')

  if (error) {
    throw new Error(`rf_cta_cte_proveedores: ${error.message}`)
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id_proveedor: String(row.id_proveedor),
    nombre: String(row.nombre),
    activo: Boolean(row.activo),
    moneda: row.moneda as Moneda,
    saldo: Number(row.saldo),
    vencido: Number(row.vencido),
    sin_valorizar: Number(row.sin_valorizar),
  }))
}

export async function getResumenProveedorCuentaCorriente(
  idProveedor: string,
): Promise<ResumenCuentaCorrienteMoneda[]> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .rpc('rf_cta_cte_proveedores')
    .eq('id_proveedor', idProveedor)

  if (error) {
    throw new Error(`getResumenProveedorCuentaCorriente: ${error.message}`)
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    moneda: row.moneda as Moneda,
    saldo: Number(row.saldo),
    vencido: Number(row.vencido),
    sin_valorizar: Number(row.sin_valorizar),
  }))
}

export async function listProveedoresCuentaCorrientePaginado(opts: {
  busqueda?: string
  filtro?: FiltroCuentaCorriente
  limite?: number
  desplazamiento?: number
}): Promise<{ items: ProveedorCuentaCorrienteAgrupado[]; total: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_cta_cte_proveedores_paginado', {
    p_busqueda: opts.busqueda?.trim() || null,
    p_filtro: opts.filtro ?? 'todos',
    p_limite: opts.limite ?? 25,
    p_desplazamiento: opts.desplazamiento ?? 0,
  })

  if (error) {
    throw new Error(`rf_cta_cte_proveedores_paginado: ${error.message}`)
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>
  const total = rows.length > 0 ? Number(rows[0].total_count ?? 0) : 0

  return {
    items: rows.map((row) => ({
      id_proveedor: String(row.id_proveedor),
      nombre: String(row.nombre),
      activo: Boolean(row.activo),
      saldos: ((row.saldos as Array<Record<string, unknown>>) ?? []).map((s) => ({
        moneda: s.moneda as Moneda,
        saldo: Number(s.saldo),
        vencido: Number(s.vencido),
        sin_valorizar: Number(s.sin_valorizar),
      })),
    })),
    total,
  }
}
