import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import type {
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
