import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import { createServerClient } from '@/lib/dal/supabase'
import type {
  CargoImputadoProveedor,
  IngresoSinValorizarProveedor,
} from '@/lib/types/cuenta-corriente'
import type { Moneda } from '@/lib/types/moneda'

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

    const rows = ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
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
    }))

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

  return ((data ?? []) as Array<Record<string, unknown>>).map((i) => ({
    id_ingreso: String(i.id_ingreso),
    numero_remito: i.numero_remito ? String(i.numero_remito) : null,
    numero_parte: i.numero_parte == null ? null : Number(i.numero_parte),
    fecha: String(i.fecha),
    fecha_vencimiento: i.fecha_vencimiento ? String(i.fecha_vencimiento) : null,
    moneda: (i.moneda as Moneda | null) ?? null,
  }))
}
