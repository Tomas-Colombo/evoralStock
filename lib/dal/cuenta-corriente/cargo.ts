import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import {
  agruparCargos,
  type GrupoFacturaProveedor,
} from '@/lib/cuenta-corriente/dominio/agrupar-cargos'
import type { EstadoFacturaFiltro } from '@/lib/cuenta-corriente/dominio/filtros-cuenta'
import { createServerClient } from '@/lib/dal/supabase'
import type {
  CargoImputadoProveedor,
  IngresoSinValorizarProveedor,
} from '@/lib/types/cuenta-corriente'
import type { Moneda } from '@/lib/types/moneda'
import { escaparPatronLike } from '@/lib/utils/patron-like'

function mapearCargo(row: Record<string, unknown>): CargoImputadoProveedor {
  return {
    id_cargo: String(row.id_cargo),
    id_proveedor: String(row.id_proveedor),
    origen: row.origen as CargoImputadoProveedor['origen'],
    id_ingreso: row.id_ingreso ? String(row.id_ingreso) : null,
    numero_remito: row.numero_remito ? String(row.numero_remito) : null,
    numero_parte: row.numero_parte == null ? null : Number(row.numero_parte),
    fecha: String(row.fecha),
    fecha_vencimiento: row.fecha_vencimiento ? String(row.fecha_vencimiento) : null,
    moneda: row.moneda as Moneda,
    total: Number(row.total),
    dirigido: Number(row.dirigido),
    a_cuenta: Number(row.a_cuenta),
    pagado: Number(row.pagado),
    resta: Number(row.resta),
    vencido: Boolean(row.vencido),
  }
}

function mapearSinValorizar(row: Record<string, unknown>): IngresoSinValorizarProveedor {
  return {
    id_ingreso: String(row.id_ingreso),
    numero_remito: row.numero_remito ? String(row.numero_remito) : null,
    numero_parte: row.numero_parte == null ? null : Number(row.numero_parte),
    fecha: String(row.fecha),
    fecha_vencimiento: row.fecha_vencimiento ? String(row.fecha_vencimiento) : null,
    moneda: (row.moneda as Moneda | null) ?? null,
  }
}

/** Página de facturas ya filtrada en la base. `total` cuenta facturas, no partes. */
export async function listFacturasProveedorPaginado(
  idProveedor: string,
  opts: {
    estado?: EstadoFacturaFiltro
    moneda?: Moneda
    remito?: string
    desde?: string
    hasta?: string
    pagina: number
    limite: number
  },
): Promise<{ grupos: GrupoFacturaProveedor[]; total: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_cta_cte_proveedor_facturas_paginado', {
    p_id_proveedor: idProveedor,
    p_estado: opts.estado ?? 'todas',
    p_moneda: opts.moneda ?? null,
    p_remito: opts.remito || null,
    p_desde: opts.desde || null,
    p_hasta: opts.hasta || null,
    p_limite: opts.limite,
    p_desplazamiento: (opts.pagina - 1) * opts.limite,
  })
  if (error) {
    throw new Error(`rf_cta_cte_proveedor_facturas_paginado: ${error.message}`)
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>
  return {
    grupos: agruparCargos(
      rows.filter((r) => !r.sin_valorizar).map(mapearCargo),
      rows.filter((r) => r.sin_valorizar).map(mapearSinValorizar),
    ),
    total: rows.length > 0 ? Number(rows[0].total_count) : 0,
  }
}

/** Tope del desplegable de "Registrar pago"; el resto se encuentra por remito. */
export const MAX_CARGOS_PARA_PAGAR = 50

/** Cargos con saldo de una moneda, del más viejo al más nuevo. */
export async function listCargosPendientesProveedor(opts: {
  idProveedor: string
  moneda: Moneda
  remito?: string
}): Promise<{ cargos: CargoImputadoProveedor[]; hayMas: boolean }> {
  const supabase = await createServerClient()
  let q = supabase
    .rpc('rf_cta_cte_proveedor_cargos', { p_id_proveedor: opts.idProveedor })
    .eq('moneda', opts.moneda)
    .gt('resta', 0)
  if (opts.remito) q = q.ilike('numero_remito', `%${escaparPatronLike(opts.remito)}%`)

  const { data, error } = await q
    .order('fecha', { ascending: true })
    .order('id_cargo', { ascending: true })
    // Uno de más, solo para saber si quedaron afuera.
    .limit(MAX_CARGOS_PARA_PAGAR + 1)
  if (error) throw new Error(`listCargosPendientesProveedor: ${error.message}`)

  const rows = (data ?? []) as Array<Record<string, unknown>>
  return {
    cargos: rows.slice(0, MAX_CARGOS_PARA_PAGAR).map(mapearCargo),
    hayMas: rows.length > MAX_CARGOS_PARA_PAGAR,
  }
}

export async function listCargosImputadosProveedor(
  idProveedor: string,
): Promise<CargoImputadoProveedor[]> {
  const supabase = await createServerClient()
  const todos: CargoImputadoProveedor[] = []
  const lote = 1000
  let offset = 0

  while (true) {
    const { data, error } = await supabase
      .rpc('rf_cta_cte_proveedor_cargos', {
        p_id_proveedor: idProveedor,
      })
      .range(offset, offset + lote - 1)

    if (error) {
      throw new Error(`rf_cta_cte_proveedor_cargos: ${error.message}`)
    }

    const rows = ((data ?? []) as Array<Record<string, unknown>>).map(mapearCargo)

    todos.push(...rows)
    if (rows.length < lote) break
    offset += lote
  }

  return todos
}

export async function registrarSaldoInicialProveedor(input: {
  idProveedor: string
  moneda: Moneda
  monto: number
  fecha: string
  fechaVencimiento: string | null
  ip?: string | null
}): Promise<{ ok: true; idCargo: string } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_registrar_saldo_inicial_proveedor', {
    p_id_proveedor: input.idProveedor,
    p_moneda: input.moneda,
    p_monto: input.monto,
    p_fecha: input.fecha,
    p_fecha_vencimiento: input.fechaVencimiento,
    p_ip: input.ip ?? null,
  })

  if (error) {
    return {
      ok: false,
      reason: errorDeRpc('sp_registrar_saldo_inicial_proveedor', error),
    }
  }
  return { ok: true, idCargo: String(data) }
}

export async function eliminarSaldoInicialProveedor(input: {
  idCargo: string
  ip?: string | null
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_eliminar_saldo_inicial_proveedor', {
    p_id_cargo: input.idCargo,
    p_ip: input.ip ?? null,
  })

  if (error) {
    return {
      ok: false,
      reason: errorDeRpc('sp_eliminar_saldo_inicial_proveedor', error),
    }
  }
  return { ok: true }
}

export async function listIngresosSinValorizarProveedor(
  idProveedor: string,
): Promise<IngresoSinValorizarProveedor[]> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('rf_cta_cte_proveedor_sin_valorizar', {
    p_id_proveedor: idProveedor,
  })

  if (error) {
    throw new Error(`rf_cta_cte_proveedor_sin_valorizar: ${error.message}`)
  }

  return ((data ?? []) as Array<Record<string, unknown>>).map(mapearSinValorizar)
}
