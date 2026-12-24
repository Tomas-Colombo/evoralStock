import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import { createServerClient } from '@/lib/dal/supabase'
import type {
  CondicionPago,
  ProveedorCondicionPagoRow,
} from '@/lib/types/cuenta-corriente'
import type { Moneda } from '@/lib/types/moneda'

export async function getCondicionProveedor(
  idProveedor: string,
): Promise<ProveedorCondicionPagoRow | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('proveedor_condicion_pago')
    .select('id_proveedor, id_tenant, condicion_pago, plazo_dias, moneda, updated_at')
    .eq('id_proveedor', idProveedor)
    .maybeSingle()

  if (error) {
    throw new Error(`getCondicionProveedor: ${error.message}`)
  }
  return (data as ProveedorCondicionPagoRow | null) ?? null
}

export async function listCondicionesProveedor(): Promise<ProveedorCondicionPagoRow[]> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('proveedor_condicion_pago')
    .select('id_proveedor, id_tenant, condicion_pago, plazo_dias, moneda, updated_at')

  if (error) {
    throw new Error(`listCondicionesProveedor: ${error.message}`)
  }
  return (data as ProveedorCondicionPagoRow[] | null) ?? []
}

export async function setCondicionProveedor(input: {
  idProveedor: string
  condicion: CondicionPago
  plazoDias: number | null
  moneda: Moneda
  ip?: string | null
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_set_condicion_proveedor', {
    p_id_proveedor: input.idProveedor,
    p_condicion: input.condicion,
    p_plazo_dias: input.plazoDias,
    p_moneda: input.moneda,
    p_ip: input.ip ?? null,
  })

  if (error) {
    return { ok: false, reason: errorDeRpc('sp_set_condicion_proveedor', error) }
  }
  return { ok: true }
}

export async function cambiarCondicionIngreso(input: {
  idIngreso: string
  condicion: CondicionPago
  plazoDias: number | null
  ip?: string | null
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_cambiar_condicion_ingreso', {
    p_id_ingreso: input.idIngreso,
    p_condicion: input.condicion,
    p_plazo_dias: input.plazoDias,
    p_ip: input.ip ?? null,
  })

  if (error) {
    return { ok: false, reason: errorDeRpc('sp_cambiar_condicion_ingreso', error) }
  }
  return { ok: true }
}
