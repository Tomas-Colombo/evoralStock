import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import { errorDeRpc } from '@/lib/dal/errors'
import type { CuentaDestinoRow, MedioPago, TipoCuentaDestino } from '@/lib/types/ventas'

/**
 * Cuentas donde entra la plata de las ventas (00047): la caja del local, una
 * cuenta bancaria, una billetera virtual.
 *
 * No hay SP: el CRUD va directo por PostgREST bajo la política RLS del tenant,
 * como el resto de las tablas de configuración.
 */
export async function listCuentasDestino(opts?: {
  soloActivas?: boolean
}): Promise<CuentaDestinoRow[]> {
  const supabase = await createServerClient()
  let q = supabase
    .from('cuenta_destino')
    .select('*')
    .order('es_predeterminada', { ascending: false })
    .order('nombre', { ascending: true })
  if (opts?.soloActivas) q = q.eq('activo', true)
  const { data, error } = await q
  if (error) throw new Error(`listCuentasDestino: ${error.message}`)
  return (data ?? []) as CuentaDestinoRow[]
}

/**
 * Página del listado con `total`, para el pager de `/precios/cuentas`.
 * Mismo contrato que `listVentasPaginado`: el orden lo fija el server para
 * que la predeterminada quede siempre visible arriba de todo.
 */
export async function listCuentasDestinoPaginado(opts: {
  page: number
  pageSize: number
  soloActivas?: boolean
}): Promise<{ rows: CuentaDestinoRow[]; total: number }> {
  const supabase = await createServerClient()
  const from = (Math.max(1, opts.page) - 1) * opts.pageSize
  const to = from + opts.pageSize - 1

  let q = supabase
    .from('cuenta_destino')
    .select('*', { count: 'exact' })
    .order('es_predeterminada', { ascending: false })
    .order('nombre', { ascending: true })
    .range(from, to)
  if (opts.soloActivas) q = q.eq('activo', true)

  const { data, count, error } = await q
  if (error) throw new Error(`listCuentasDestinoPaginado: ${error.message}`)
  return { rows: (data ?? []) as CuentaDestinoRow[], total: count ?? 0 }
}

/**
 * Alta atómica de cuenta destino con retenciones y aranceles iniciales
 * (`sp_crear_cuenta_destino`).
 */
export async function spCrearCuentaDestino(input: {
  nombre: string
  tipo: TipoCuentaDestino
  titular?: string | null
  identificador?: string | null
  retenciones?: {
    ret_iva_pct: number
    ret_ganancias_pct: number
    ret_iibb_pct: number
    imp_deb_cred_pct: number
  }
  aranceles?: Array<{
    medio: MedioPago
    arancelPct: number
    ivaArancelPct: number
    diasAcreditacion: number
  }>
  ip?: string | null
}): Promise<string> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_crear_cuenta_destino', {
    p_nombre: input.nombre,
    p_tipo: input.tipo,
    p_titular: input.titular ?? null,
    p_identificador: input.identificador ?? null,
    p_ret_iva_pct: input.retenciones?.ret_iva_pct ?? 0,
    p_ret_ganancias_pct: input.retenciones?.ret_ganancias_pct ?? 0,
    p_ret_iibb_pct: input.retenciones?.ret_iibb_pct ?? 0,
    p_imp_deb_cred_pct: input.retenciones?.imp_deb_cred_pct ?? 0,
    p_aranceles: input.aranceles ?? [],
    p_ip: input.ip ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_crear_cuenta_destino', error))
  return data as string
}

export async function updateCuentaDestino(
  id: string,
  patch: {
    nombre?: string
    tipo?: TipoCuentaDestino
    titular?: string | null
    identificador?: string | null
    activo?: boolean
    // Retenciones (00057). Van en la cuenta y no en el tarifario porque
    // dependen de la situación fiscal del comercio, no del plan de cuotas.
    ret_iva_pct?: number
    ret_ganancias_pct?: number
    ret_iibb_pct?: number
    imp_deb_cred_pct?: number
  },
): Promise<void> {
  const supabase = await createServerClient()
  const { error } = await supabase
    .from('cuenta_destino')
    .update(patch)
    .eq('id_cuenta_destino', id)
  if (error) throw new Error(`updateCuentaDestino: ${error.message}`)
}

/**
 * Marca UNA cuenta como predeterminada de forma atómica (`sp_marcar_cuenta_predeterminada`).
 */
export async function spMarcarCuentaPredeterminada(
  id: string,
  ip?: string | null,
): Promise<void> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_marcar_cuenta_predeterminada', {
    p_id: id,
    p_ip: ip ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_marcar_cuenta_predeterminada', error))
}
