import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerClient } from '@/lib/dal/supabase'
import { fetchCotizacionBcra } from '@/lib/cotizacion/servidor'

export type CotizacionVigente = {
  modo: 'automatica' | 'manual'
  valor: number
  fecha: string | null
  fechaValor: string | null
  origen: 'bcra' | 'manual'
  desactualizada: boolean
  idCotizacion?: string | null
}

export type SincronizacionBcraResult =
  | { ok: true; data: CotizacionVigente }
  | { ok: false; reason: string }

interface SpGetCotizacionRow {
  modo: 'automatica' | 'manual'
  id_cotizacion: string | null
  valor: number | null
  fecha: string | null
  fecha_valor: string | null
  origen: 'bcra' | 'manual' | null
  desactualizada: boolean
}

function extraerSlugRpc(error: { message: string }): string {
  const clean = error.message.replace(/^.*(?:sp_[a-z_]+):\s*/i, '').trim()
  const match = clean.match(/([a-z0-9_-]+)/)
  return match ? match[1] : clean
}

/**
 * Lectura pura de la cotización vigente para visualización en pantallas.
 * Solo consulta sp_get_cotizacion_vigente: sin fetch al BCRA ni escrituras en base de datos.
 * Retorna null si no existe ninguna cotización cargada previamente.
 */
export async function leerCotizacionVigente(
  client?: SupabaseClient,
): Promise<CotizacionVigente | null> {
  const supabase = client ?? (await createServerClient())
  const { data: raw, error } = await supabase.rpc('sp_get_cotizacion_vigente')
  if (error) throw new Error(extraerSlugRpc(error))

  const vigente = raw as SpGetCotizacionRow | null
  if (!vigente || vigente.valor === null || Number(vigente.valor) <= 0) {
    return null
  }

  return {
    modo: vigente.modo,
    valor: Number(vigente.valor),
    fecha: vigente.fecha,
    fechaValor: vigente.fecha_valor,
    origen: vigente.origen ?? (vigente.modo === 'manual' ? 'manual' : 'bcra'),
    desactualizada: Boolean(vigente.desactualizada),
    idCotizacion: vigente.id_cotizacion,
  }
}

/**
 * Consulta la cotización vigente para el tenant actual.
 * Utilizado por las conversiones monetarias y visualización de cotización.
 * NO exige permiso de edición: es una lectura de sistema/operativa.
 *
 * En modo automático:
 * - Si no está desactualizada y tiene valor de hoy, la retorna directamente.
 * - Si desactualizada=true (aún no se consultó hoy o falló previo), consulta el BCRA.
 * - Si el BCRA responde bien, persiste con desactualizada=false y retorna valor actualizado.
 * - Si el BCRA falla y existe un valor anterior, retorna el anterior con desactualizada=true.
 * - Si no existe ningún valor previo, lanza error 'sin-cotizacion-dolar'.
 */
export async function getCotizacionVigente(
  client?: SupabaseClient,
): Promise<CotizacionVigente> {
  const supabase = client ?? (await createServerClient())
  const { data: raw, error } = await supabase.rpc('sp_get_cotizacion_vigente')
  if (error) throw new Error(extraerSlugRpc(error))

  const vigente = raw as SpGetCotizacionRow

  if (vigente.modo === 'manual') {
    if (vigente.valor === null || vigente.valor <= 0) {
      throw new Error('sin-cotizacion-dolar')
    }
    return {
      modo: 'manual',
      valor: Number(vigente.valor),
      fecha: vigente.fecha,
      fechaValor: vigente.fecha_valor,
      origen: 'manual',
      desactualizada: Boolean(vigente.desactualizada),
      idCotizacion: vigente.id_cotizacion,
    }
  }

  // Modo automático: si ya tenemos la fila de hoy con desactualizada=false
  if (!vigente.desactualizada && vigente.valor !== null && vigente.valor > 0) {
    return {
      modo: 'automatica',
      valor: Number(vigente.valor),
      fecha: vigente.fecha,
      fechaValor: vigente.fecha_valor,
      origen: 'bcra',
      desactualizada: false,
      idCotizacion: vigente.id_cotizacion,
    }
  }

  // Si desactualizada=true, intentamos consultar al BCRA
  const bcraRes = await fetchCotizacionBcra()

  if (bcraRes.ok) {
    const { error: errReg } = await supabase.rpc('sp_registrar_cotizacion_bcra', {
      p_valor: bcraRes.valor,
      p_fecha_valor: bcraRes.fechaValor,
      p_desactualizada: false,
    })
    if (errReg) throw new Error(extraerSlugRpc(errReg))

    const { data: updatedRaw, error: errUpd } = await supabase.rpc('sp_get_cotizacion_vigente')
    if (errUpd) throw new Error(extraerSlugRpc(errUpd))
    const updated = (updatedRaw ?? {}) as Partial<SpGetCotizacionRow>

    return {
      modo: 'automatica',
      valor: Number(updated.valor ?? bcraRes.valor),
      fecha: updated.fecha ?? null,
      fechaValor: updated.fecha_valor ?? bcraRes.fechaValor,
      origen: 'bcra',
      desactualizada: false,
      idCotizacion: updated.id_cotizacion ?? null,
    }
  }

  // Si falla el BCRA pero teníamos un valor anterior
  if (vigente.valor !== null && vigente.valor > 0) {
    return {
      modo: 'automatica',
      valor: Number(vigente.valor),
      fecha: vigente.fecha,
      fechaValor: vigente.fecha_valor,
      origen: 'bcra',
      desactualizada: true,
      idCotizacion: vigente.id_cotizacion,
    }
  }

  throw new Error('sin-cotizacion-dolar')
}

/**
 * Fuerza la sincronización con la API oficial del BCRA.
 * Si la sincronización falla, NO pisa una fila de hoy que ya estaba bien.
 */
export async function sincronizarCotizacionBcra(
  client?: SupabaseClient,
): Promise<SincronizacionBcraResult> {
  const supabase = client ?? (await createServerClient())

  const bcraRes = await fetchCotizacionBcra()
  if (!bcraRes.ok) {
    // Si falla el BCRA, retornamos el error sin pisar ninguna fila existente
    return { ok: false, reason: bcraRes.reason }
  }

  const { error: errReg } = await supabase.rpc('sp_registrar_cotizacion_bcra', {
    p_valor: bcraRes.valor,
    p_fecha_valor: bcraRes.fechaValor,
    p_desactualizada: false,
  })
  if (errReg) throw new Error(extraerSlugRpc(errReg))

  const { data: updatedRaw, error: errUpd } = await supabase.rpc('sp_get_cotizacion_vigente')
  if (errUpd) throw new Error(extraerSlugRpc(errUpd))
  const updated = (updatedRaw ?? {}) as Partial<SpGetCotizacionRow>

  return {
    ok: true,
    data: {
      modo: 'automatica',
      valor: Number(updated.valor ?? bcraRes.valor),
      fecha: updated.fecha ?? null,
      fechaValor: updated.fecha_valor ?? bcraRes.fechaValor,
      origen: 'bcra',
      desactualizada: false,
      idCotizacion: updated.id_cotizacion ?? null,
    },
  }
}

/**
 * Fija la cotización manual y conmuta el tenant a modo manual.
 */
export async function spSetCotizacionManual(
  params: { valor: number; ip?: string | null },
  client?: SupabaseClient,
): Promise<void> {
  const supabase = client ?? (await createServerClient())
  const { error } = await supabase.rpc('sp_set_cotizacion_manual', {
    p_valor: params.valor,
    p_ip: params.ip ?? null,
  })
  if (error) throw new Error(extraerSlugRpc(error))
}


export async function spSetModoCotizacion(
  params: { modo: 'automatica' | 'manual'; ip?: string | null },
  client?: SupabaseClient,
): Promise<void> {
  const supabase = client ?? (await createServerClient())
  const { error } = await supabase.rpc('sp_set_modo_cotizacion', {
    p_modo: params.modo,
    p_ip: params.ip ?? null,
  })
  if (error) throw new Error(extraerSlugRpc(error))
}

export type ResumenRevaluacionUsd = {
  costos_cambian: number
  precios_suben: number | null
  precios_bajan: number | null
  con_precio_fijo: number | null
  sin_regla: number | null
  debajo_del_costo: number | null
  omitidos: number
  cotizacion: number
  huella: string | null
}

/**
 * Previsualiza el impacto de revaluar los costos vigentes en USD al dólar actual.
 */
export async function rfPrevisualizarRevaluacionUsd(
  client?: SupabaseClient,
): Promise<ResumenRevaluacionUsd> {
  const supabase = client ?? (await createServerClient())
  const { data, error } = await supabase.rpc('rf_previsualizar_revaluacion_usd')
  if (error) throw new Error(extraerSlugRpc(error))
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined
  if (!row) throw new Error('sin-cotizacion-dolar')
  return {
    costos_cambian: Number(row.costos_cambian ?? 0),
    precios_suben: row.precios_suben == null ? null : Number(row.precios_suben),
    precios_bajan: row.precios_bajan == null ? null : Number(row.precios_bajan),
    con_precio_fijo: row.con_precio_fijo == null ? null : Number(row.con_precio_fijo),
    sin_regla: row.sin_regla == null ? null : Number(row.sin_regla),
    debajo_del_costo: row.debajo_del_costo == null ? null : Number(row.debajo_del_costo),
    omitidos: Number(row.omitidos ?? 0),
    cotizacion: Number(row.cotizacion ?? 0),
    huella: typeof row.huella === 'string' ? row.huella : null,
  }
}

/**
 * Revalúa masivamente los costos vigentes en USD al tipo de cambio actual.
 * Devuelve la cantidad de costos revaluados, cuántos se omitieron por no tener costo_original_usd,
 * y cuántos se omitieron por no tener cambios en la cotización aplicada.
 */
export async function spRevaluarCostosUsd(
  params?: {
    ip?: string | null
    actualizarPrecio?: boolean
    huellaPrecios?: string | null
    cotizacionEsperada?: number | null
  },
  client?: SupabaseClient,
): Promise<{ revaluados: number; omitidos_sin_original: number; sin_cambios: number }> {
  const supabase = client ?? (await createServerClient())
  const { data, error } = await supabase.rpc('sp_revaluar_costos_usd_vigentes', {
    p_ip: params?.ip ?? null,
    p_actualizar_precio: params?.actualizarPrecio ?? false,
    p_huella_precios: params?.huellaPrecios ?? null,
    p_cotizacion_esperada: params?.cotizacionEsperada ?? null,
  })
  if (error) throw new Error(extraerSlugRpc(error))
  const res = (data ?? {}) as { revaluados?: number; omitidos_sin_original?: number; sin_cambios?: number }
  return {
    revaluados: res.revaluados ?? 0,
    omitidos_sin_original: res.omitidos_sin_original ?? 0,
    sin_cambios: res.sin_cambios ?? 0,
  }
}

export type ConteoProductosCostoUsd = {
  revaluables: number
  omitidas: number
}

/**
 * Cuenta cuántos productos tienen costo vigente en moneda USD revaluables
 * (con costo_original_usd no nulo) y cuántos se omiten por no tener costo original.
 * Usado para confirmar el alcance de la revaluación masiva en Control de Precios.
 */
export async function countProductosCostoUsdVigentes(
  client: SupabaseClient | undefined,
  // Requerido: sin ver_costos la RLS de costo_producto da 0 filas y el conteo
  // diría "0 productos a revaluar" en vez de "falta permiso".
  opts: { puedeVerCostos: boolean },
): Promise<ConteoProductosCostoUsd | null> {
  if (!opts.puedeVerCostos) {
    return null
  }
  const supabase = client ?? (await createServerClient())
  const [resRev, resOmit] = await Promise.all([
    supabase
      .from('costo_producto')
      .select('id_costo, producto!inner(activo)', { count: 'exact', head: true })
      .is('vigente_hasta', null)
      .eq('moneda', 'USD')
      .eq('producto.activo', true)
      .not('costo_original_usd', 'is', null),
    supabase
      .from('costo_producto')
      .select('id_costo, producto!inner(activo)', { count: 'exact', head: true })
      .is('vigente_hasta', null)
      .eq('moneda', 'USD')
      .eq('producto.activo', true)
      .is('costo_original_usd', null),
  ])

  if (resRev.error) throw new Error(extraerSlugRpc(resRev.error))
  if (resOmit.error) throw new Error(extraerSlugRpc(resOmit.error))

  return {
    revaluables: resRev.count ?? 0,
    omitidas: resOmit.count ?? 0,
  }
}
