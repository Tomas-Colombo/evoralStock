import 'server-only'
import { createServerClient } from '@/lib/dal/supabase'
import type {
  PreviewLiquidacionPayload,
  GenerarLiquidacionPayload,
  ExcluirDetalleLiquidacionPayload,
  ReincluirDetalleLiquidacionPayload,
  MarcarLiquidacionPagadaPayload,
} from '@/lib/validation/revendedoras'
import type {
  CuentaCorrienteRevendedora,
  LiquidacionRevendedoraRow,
  PagoRevendedoraRow,
  PreviewLiquidacionResponse,
} from '@/lib/types/revendedoras'
import { estimarComision } from '@/lib/revendedoras/dominio/resolver-comision'
import { instanteDeDia } from '@/lib/utils/hoy'
import { extractErrorSlug, type ReglaSlug } from '../slug-error'

const REGLAS_SLUG: readonly ReglaSlug[] = [
  { slug: 'no-permission', codigo: '42501' },
  { slug: 'modulo-revendedoras-deshabilitado' },
  { slug: 'revendedora-not-found' },
  { slug: 'liquidacion-vacia' },
  { slug: 'detalle-not-found' },
  { slug: 'detalle-ya-liquidado' },
  { slug: 'liquidacion-no-encontrada' },
  { slug: 'liquidacion-ya-pagada' },
  { slug: 'cuenta-invalida-liquidacion' },
  { slug: 'monto-pago-invalido' },
]

export async function previewLiquidacion(
  payload: PreviewLiquidacionPayload,
): Promise<{ ok: true; data: PreviewLiquidacionResponse } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('preview_liquidacion', {
    p_id_revendedora: payload.id_revendedora,
    p_desde: payload.desde,
    p_hasta: payload.hasta,
    p_postergados: payload.postergados,
  })

  if (error) {
    return { ok: false, reason: extractErrorSlug(error, REGLAS_SLUG) }
  }

  const res = data as PreviewLiquidacionResponse
  const lineas = res.lineas ?? []
  if (lineas.length === 0) {
    return { ok: true, data: res }
  }

  const itemIds = lineas.map((l) => l.id_item).filter(Boolean)
  const { data: itemsData } = await supabase
    .from('item_producto')
    .select(`
      id_item,
      producto:id_producto (
        nombre,
        sku
      )
    `)
    .in('id_item', itemIds)

  interface ItemJoinRow {
    id_item: string
    producto: { nombre: string; sku: string } | null
  }

  const itemsMap = new Map<string, { nombre: string; sku: string }>()
  for (const it of (itemsData as unknown as ItemJoinRow[]) ?? []) {
    itemsMap.set(it.id_item, {
      nombre: it.producto?.nombre ?? 'Producto',
      sku: it.producto?.sku ?? '',
    })
  }

  const porcentajeResuelto = Number(res.porcentaje_resuelto ?? 0)

  const hydratedLineas = lineas.map((l) => {
    const info = itemsMap.get(l.id_item)
    const precio = Number(l.precio_venta ?? 0)
    const comisionEst = estimarComision(precio, porcentajeResuelto).montoEstimado
    return {
      ...l,
      nombre_producto: info?.nombre ?? 'Producto',
      sku: info?.sku ?? '',
      monto_comision_estimada: comisionEst,
      porcentaje_preview: porcentajeResuelto,
    }
  })

  return {
    ok: true,
    data: {
      ...res,
      lineas: hydratedLineas,
    },
  }
}

/**
 * Fecha (timestamp) de la venta más vieja de la revendedora que todavía no se
 * liquidó. Arma el período por defecto de una liquidación nueva: con el mes
 * en curso, lo vendido antes quedaba afuera sin que nadie lo notara.
 *
 * No descarta devoluciones: una línea devuelta solo puede adelantar el
 * `desde`, y `preview_liquidacion` igual la filtra.
 */
export async function primeraVentaPendienteLiquidacion(
  idRevendedora: string,
): Promise<string | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('venta')
    .select('fecha, detalle_venta!inner(id_detalle_venta)')
    .eq('canal', 'revendedora')
    .eq('id_revendedora', idRevendedora)
    .eq('estado_venta', 'registrada')
    .is('detalle_venta.id_liquidacion', null)
    .eq('detalle_venta.excluida_liquidacion', false)
    .order('fecha', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`primeraVentaPendienteLiquidacion: ${error.message}`)
  return data?.fecha ?? null
}

export async function generarLiquidacion(
  payload: GenerarLiquidacionPayload,
): Promise<{ ok: true; data: string } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_generar_liquidacion', {
    p_id_revendedora: payload.id_revendedora,
    p_desde: payload.desde,
    p_hasta: payload.hasta,
    p_observaciones: payload.observaciones ?? null,
    p_postergados: payload.postergados,
  })

  if (error) {
    return { ok: false, reason: extractErrorSlug(error, REGLAS_SLUG) }
  }

  return { ok: true, data: data as string }
}

export async function excluirDetalleLiquidacion(
  payload: ExcluirDetalleLiquidacionPayload,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_excluir_detalle_liquidacion', {
    p_id_detalle: payload.id_detalle,
    p_motivo: payload.motivo ?? null,
  })

  if (error) {
    return { ok: false, reason: extractErrorSlug(error, REGLAS_SLUG) }
  }

  return { ok: true }
}

export async function reincluirDetalleLiquidacion(
  payload: ReincluirDetalleLiquidacionPayload,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_reincluir_detalle_liquidacion', {
    p_id_detalle: payload.id_detalle,
  })

  if (error) {
    return { ok: false, reason: extractErrorSlug(error, REGLAS_SLUG) }
  }

  return { ok: true }
}

export async function marcarLiquidacionPagada(
  payload: MarcarLiquidacionPagadaPayload,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_marcar_liquidacion_pagada', {
    p_id_liquidacion: payload.id_liquidacion,
    p_id_cuenta: payload.id_cuenta,
    p_monto: payload.monto,
    p_metodo: payload.metodo ?? null,
    p_referencia: payload.referencia ?? null,
    p_fecha: payload.fecha ? instanteDeDia(payload.fecha) : null,
  })

  if (error) {
    return { ok: false, reason: extractErrorSlug(error, REGLAS_SLUG) }
  }

  return { ok: true }
}

export async function obtenerCuentaCorrienteRevendedora(
  idRevendedora: string,
): Promise<{ ok: true; data: CuentaCorrienteRevendedora } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .rpc('rf_cuenta_corriente_revendedora', {
      p_id_revendedora: idRevendedora,
    })
    .single()

  if (error) {
    return { ok: false, reason: extractErrorSlug(error, REGLAS_SLUG) }
  }

  const row = data as Record<string, unknown>
  return {
    ok: true,
    data: {
      // El SQL la devuelve como monto_en_poder: leer total_en_poder daba
      // siempre undefined y la pestaña Cuenta mostraba $0.
      total_en_poder: Number(row.monto_en_poder ?? 0),
      total_vendido: Number(row.total_vendido ?? 0),
      total_devuelto: Number(row.total_devuelto ?? 0),
      total_comision_liquidada: Number(row.total_comision_liquidada ?? 0),
      total_liquidado: Number(row.total_liquidado ?? 0),
      total_pagado: Number(row.total_pagado ?? 0),
      adeudado: Number(row.adeudado ?? 0),
      total_perdida: Number(row.total_perdida ?? 0),
    },
  }
}

export async function listarLiquidacionesRevendedora(
  idRevendedora: string,
): Promise<{ ok: true; data: LiquidacionRevendedoraRow[] } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('liquidacion_revendedora')
    .select('*')
    .eq('id_revendedora', idRevendedora)
    .order('periodo_desde', { ascending: false })
    .limit(200)

  if (error) {
    return { ok: false, reason: extractErrorSlug(error, REGLAS_SLUG) }
  }

  return { ok: true, data: (data ?? []) as LiquidacionRevendedoraRow[] }
}

export interface LineaLiquidacionDetalle {
  id_detalle_venta: string
  id_venta: string
  precio_venta: number
  monto_comision: number
  porcentaje_comision_preview: number
  fecha_venta: string
  nombre_producto: string
  sku: string
}

export interface LiquidacionConDetalle {
  liquidacion: LiquidacionRevendedoraRow
  pagos: PagoRevendedoraRow[]
  lineas: LineaLiquidacionDetalle[]
}

export async function obtenerLiquidacionConDetalle(
  idLiquidacion: string,
): Promise<{ ok: true; data: LiquidacionConDetalle } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data: liq, error: liqErr } = await supabase
    .from('liquidacion_revendedora')
    .select('*, pago_revendedora(*)')
    .eq('id_liquidacion', idLiquidacion)
    .single()

  if (liqErr) {
    return { ok: false, reason: extractErrorSlug(liqErr, REGLAS_SLUG) }
  }

  const { data: lineasData, error: lineasErr } = await supabase
    .from('detalle_venta')
    .select(`
      id_detalle_venta,
      id_venta,
      precio_venta,
      monto_comision,
      porcentaje_comision_preview,
      venta:id_venta (fecha),
      producto:id_producto (nombre, sku)
    `)
    .eq('id_liquidacion', idLiquidacion)

  if (lineasErr) {
    return { ok: false, reason: extractErrorSlug(lineasErr, REGLAS_SLUG) }
  }

  interface DetalleVentaRowJoin {
    id_detalle_venta: string
    id_venta: string
    precio_venta: number | string | null
    monto_comision: number | string | null
    porcentaje_comision_preview: number | string | null
    venta: { fecha: string } | null
    producto: { nombre: string; sku: string } | null
  }

  const rawLineas = (lineasData as unknown as DetalleVentaRowJoin[]) ?? []
  const lineas: LineaLiquidacionDetalle[] = rawLineas.map((row) => ({
    id_detalle_venta: row.id_detalle_venta,
    id_venta: row.id_venta,
    precio_venta: Number(row.precio_venta ?? 0),
    monto_comision: Number(row.monto_comision ?? 0),
    porcentaje_comision_preview: Number(row.porcentaje_comision_preview ?? 0),
    fecha_venta: row.venta?.fecha ?? '',
    nombre_producto: row.producto?.nombre ?? 'Producto',
    sku: row.producto?.sku ?? '',
  }))

  const pagos = (liq.pago_revendedora ?? []) as PagoRevendedoraRow[]
  const { pago_revendedora: _pagoRevendedora, ...liquidacionRow } = liq
  void _pagoRevendedora

  return {
    ok: true,
    data: {
      liquidacion: liquidacionRow as LiquidacionRevendedoraRow,
      pagos,
      lineas,
    },
  }
}
