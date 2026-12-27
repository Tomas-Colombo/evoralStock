import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import { createServerClient } from '@/lib/dal/supabase'
import type { EstadoPagoFiltro } from '@/lib/cuenta-corriente/dominio/filtros-cuenta'
import type {
  PagoProveedorConDestino,
  PagoProveedorRow,
} from '@/lib/types/cuenta-corriente'
import type { Moneda } from '@/lib/types/moneda'

type PagoRaw = {
  id_pago: string
  id_tenant: string
  id_proveedor: string
  fecha: string
  moneda_deuda: Moneda
  moneda_entrega: Moneda
  monto_entrega: number | string
  cotizacion: number | string | null
  monto_aplicado: number | string
  monto_ars: number | string
  medio_pago: string
  id_cuenta_destino: string | null
  referencia: string | null
  id_cargo: string | null
  id_operacion: string
  id_usuario: string | null
  created_at: string
  anulacion:
    | { motivo: string }
    | Array<{ motivo: string }>
    | null
}

const PAGO_SELECT = `
  id_pago, id_tenant, id_proveedor, fecha,
  moneda_deuda, moneda_entrega, monto_entrega, cotizacion,
  monto_aplicado, monto_ars, medio_pago, id_cuenta_destino,
  referencia, id_cargo, id_operacion, id_usuario, created_at,
  anulacion:pago_proveedor_anulacion(motivo)
`

function mapearPago(row: PagoRaw): PagoProveedorRow {
  const anul = Array.isArray(row.anulacion) ? row.anulacion[0] : row.anulacion
  return {
    id_pago: row.id_pago,
    id_tenant: row.id_tenant,
    id_proveedor: row.id_proveedor,
    fecha: row.fecha,
    moneda_deuda: row.moneda_deuda,
    moneda_entrega: row.moneda_entrega,
    monto_entrega: Number(row.monto_entrega),
    cotizacion: row.cotizacion == null ? null : Number(row.cotizacion),
    monto_aplicado: Number(row.monto_aplicado),
    monto_ars: Number(row.monto_ars),
    medio_pago: row.medio_pago,
    id_cuenta_destino: row.id_cuenta_destino,
    referencia: row.referencia,
    id_cargo: row.id_cargo,
    id_operacion: row.id_operacion,
    id_usuario: row.id_usuario,
    created_at: row.created_at,
    anulado: Boolean(anul),
    motivo_anulacion: anul?.motivo ?? null,
  }
}

type UnoOLista<T> = T | T[] | null

type PagoConCargoRaw = PagoRaw & {
  cargo: UnoOLista<{
    origen: 'ingreso' | 'saldo_inicial'
    ingreso: UnoOLista<{ numero_remito: string | null; numero_parte: number | null }>
  }>
}

function unico<T>(embed: UnoOLista<T>): T | null {
  return (Array.isArray(embed) ? embed[0] : embed) ?? null
}

function mapearPagoConDestino(row: PagoConCargoRaw): PagoProveedorConDestino {
  const cargo = unico(row.cargo)
  const ingreso = cargo ? unico(cargo.ingreso) : null
  return {
    ...mapearPago(row),
    destino: cargo && {
      origen: cargo.origen,
      numero_remito: ingreso?.numero_remito ?? null,
      numero_parte: ingreso?.numero_parte ?? null,
    },
  }
}

export async function listPagosProveedorPaginado(
  idProveedor: string,
  opts: {
    pagina?: number
    limite?: number
    desde?: string
    hasta?: string
    /** Moneda de la deuda que baja el pago, no la que se entregó. */
    moneda?: Moneda
    medio?: string
    estado?: EstadoPagoFiltro
  } = {},
): Promise<{ items: PagoProveedorConDestino[]; total: number }> {
  const limite = Math.min(Math.max(opts.limite ?? 25, 1), 100)
  const pagina = Math.max(opts.pagina ?? 1, 1)
  const desde = (pagina - 1) * limite
  const hasta = desde + limite - 1

  const supabase = await createServerClient()
  let q = supabase
    .from('pago_proveedor')
    .select(
      `${PAGO_SELECT},
      cargo:cargo_proveedor(origen, ingreso:ingreso_mercaderia(numero_remito, numero_parte))`,
      { count: 'exact' },
    )
    .eq('id_proveedor', idProveedor)
  if (opts.desde) q = q.gte('fecha', opts.desde)
  if (opts.hasta) q = q.lte('fecha', opts.hasta)
  if (opts.moneda) q = q.eq('moneda_deuda', opts.moneda)
  if (opts.medio) q = q.eq('medio_pago', opts.medio)
  if (opts.estado === 'vigentes') q = q.is('anulacion', null)
  if (opts.estado === 'anulados') q = q.not('anulacion', 'is', null)

  const { data, error, count } = await q
    .order('fecha', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id_pago', { ascending: false })
    .range(desde, hasta)

  if (error?.code === 'PGRST103') {
    return { items: [], total: 0 }
  }
  if (error) {
    throw new Error(`listPagosProveedorPaginado: ${error.message}`)
  }

  return {
    items: ((data ?? []) as unknown as PagoConCargoRaw[]).map(mapearPagoConDestino),
    total: count ?? 0,
  }
}

export async function listPagosProveedor(
  idProveedor: string,
): Promise<PagoProveedorRow[]> {
  const supabase = await createServerClient()
  const todos: PagoProveedorRow[] = []
  const lote = 1000
  let offset = 0

  while (true) {
    const { data, error } = await supabase
      .from('pago_proveedor')
      .select(PAGO_SELECT)
      .eq('id_proveedor', idProveedor)
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + lote - 1)

    if (error) {
      throw new Error(`listPagosProveedor: ${error.message}`)
    }

    const rows = ((data ?? []) as PagoRaw[]).map(mapearPago)
    todos.push(...rows)
    if (rows.length < lote) break
    offset += lote
  }

  return todos
}

export async function registrarPagoProveedor(input: {
  idProveedor: string
  fecha: string
  monedaDeuda: Moneda
  monedaEntrega: Moneda
  montoEntrega: number
  cotizacion: number | null
  medioPago: string
  idCuentaDestino: string | null
  referencia: string | null
  idCargo: string | null
  idOperacion: string
  ip?: string | null
}): Promise<{ ok: true; idPago: string } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_registrar_pago_proveedor', {
    p_id_proveedor: input.idProveedor,
    p_fecha: input.fecha,
    p_moneda_deuda: input.monedaDeuda,
    p_moneda_entrega: input.monedaEntrega,
    p_monto_entrega: input.montoEntrega,
    p_cotizacion: input.cotizacion,
    p_medio_pago: input.medioPago,
    p_id_cuenta_destino: input.idCuentaDestino,
    p_referencia: input.referencia,
    p_id_cargo: input.idCargo,
    p_id_operacion: input.idOperacion,
    p_ip: input.ip ?? null,
  })

  if (error) {
    return { ok: false, reason: errorDeRpc('sp_registrar_pago_proveedor', error) }
  }
  return { ok: true, idPago: String(data) }
}

export async function anularPagoProveedor(input: {
  idPago: string
  motivo: string
  ip?: string | null
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_anular_pago_proveedor', {
    p_id_pago: input.idPago,
    p_motivo: input.motivo,
    p_ip: input.ip ?? null,
  })

  if (error) {
    return { ok: false, reason: errorDeRpc('sp_anular_pago_proveedor', error) }
  }
  return { ok: true }
}
