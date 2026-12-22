import 'server-only'
import { errorDeRpc } from '@/lib/dal/errors'
import { createServerClient } from '@/lib/dal/supabase'
import {
  buscarVentasPorProductoSchema,
  buscarVentasPuntualSchema,
} from '@/lib/validation/ventas'
import { escaparPatronLike } from '@/lib/utils/patron-like'
import type { FormaPago } from '@/lib/types/precios'
import type {
  CanalVenta,
  EstadoVenta,
  MedioPago,
  RegistrarVentaInput,
  VentaConDetalle,
  VentaRow,
} from '@/lib/types/ventas'

/** Una venta como la ve el listado: con cliente y cantidad de líneas. */
export type VentaListada = VentaRow & {
  cliente: { id_cliente: string; nombre: string; nombre_completo: string } | null
  lineas_count: number
}

/**
 * Rango temporal de un período de ventas.
 *
 * `hastaExclusivo` es EXCLUSIVO a propósito: `fecha` es `timestamptz` (00021),
 * así que un tope inclusivo con un día sin hora (`<= '2026-08-31'`) se resuelve
 * como `<= 2026-08-31T00:00:00` y deja afuera TODAS las ventas de ese día.
 * Usar `inicioDelDia()` / `inicioDelDiaSiguiente()` de `lib/fechas`.
 */
export interface PeriodoVentas {
  desde?: string
  hastaExclusivo?: string
  canal?: CanalVenta
  idRevendedora?: string
  /** Sin valor, trae registradas y anuladas. */
  estado?: EstadoVenta
}

/** Filas por request al recorrer un período completo (KPIs y export). */
const CHUNK_PERIODO = 1000

const SELECT_LISTADO = `
  *,
  cliente:cliente(id_cliente, nombre, nombre_completo),
  lineas:detalle_venta(id_detalle_venta)
`

type VentaCruda = VentaRow & {
  cliente: { id_cliente: string; nombre: string; nombre_completo: string } | null
  lineas: Array<{ id_detalle_venta: string }>
}

function aListada(r: VentaCruda): VentaListada {
  const { lineas, ...rest } = r
  return { ...rest, lineas_count: lineas?.length ?? 0 }
}

/**
 * Página del listado con `total` para paginación server-side.
 */
export async function listVentasPaginado(
  opts: PeriodoVentas & { page: number; pageSize: number },
): Promise<{ rows: VentaListada[]; total: number }> {
  const supabase = await createServerClient()
  const from = (Math.max(1, opts.page) - 1) * opts.pageSize
  const to = from + opts.pageSize - 1

  let q = supabase
    .from('venta')
    .select(SELECT_LISTADO, { count: 'exact' })
    .order('fecha', { ascending: false })
    .range(from, to)
  if (opts.desde) q = q.gte('fecha', opts.desde)
  if (opts.hastaExclusivo) q = q.lt('fecha', opts.hastaExclusivo)
  if (opts.canal) q = q.eq('canal', opts.canal)
  if (opts.idRevendedora) q = q.eq('id_revendedora', opts.idRevendedora)
  if (opts.estado) q = q.eq('estado_venta', opts.estado)
  const { data, count, error } = await q
  if (error) throw new Error(`listVentasPaginado: ${error.message}`)
  return {
    rows: ((data ?? []) as unknown as VentaCruda[]).map(aListada),
    total: count ?? 0,
  }
}

/**
 * Recorre un período COMPLETO en chunks. PostgREST topea las filas por request
 * (y un `.limit()` fijo corta en silencio), así que paginamos hasta agotar: si
 * el período tiene 3.000 ventas, salen las 3.000.
 */
async function recorrerPeriodo<T>(select: string, opts: PeriodoVentas): Promise<T[]> {
  const supabase = await createServerClient()
  const acc: T[] = []
  for (let offset = 0; ; offset += CHUNK_PERIODO) {
    let q = supabase
      .from('venta')
      .select(select)
      .order('fecha', { ascending: false })
      .range(offset, offset + CHUNK_PERIODO - 1)
    if (opts.desde) q = q.gte('fecha', opts.desde)
    if (opts.hastaExclusivo) q = q.lt('fecha', opts.hastaExclusivo)
    if (opts.canal) q = q.eq('canal', opts.canal)
    if (opts.estado) q = q.eq('estado_venta', opts.estado)
    const { data, error } = await q
    if (error) throw new Error(`recorrerPeriodo: ${error.message}`)
    const chunk = (data ?? []) as unknown as T[]
    acc.push(...chunk)
    if (chunk.length < CHUNK_PERIODO) return acc
  }
}

/**
 * Totales del período COMPLETO — no de la página visible. Los KPIs no pueden
 * depender de cuántas filas entraron en la página actual.
 */
export async function resumenVentasPeriodo(
  opts: PeriodoVentas,
): Promise<{ registradas: number; anuladas: number; facturado: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .rpc('rf_resumen_ventas_periodo', {
      p_desde: opts.desde ?? null,
      p_hasta_exclusivo: opts.hastaExclusivo ?? null,
      p_canal: opts.canal ?? null,
    })
    .single<{ registradas: number | string; anuladas: number | string; facturado: number | string }>()
  if (error) throw new Error(`resumenVentasPeriodo: ${error.message}`)
  return {
    registradas: Number(data?.registradas ?? 0),
    anuladas: Number(data?.anuladas ?? 0),
    facturado: Number(data?.facturado ?? 0),
  }
}

/** Todas las ventas del período, para exportar. */
export async function listVentasPeriodo(opts: PeriodoVentas): Promise<VentaListada[]> {
  const filas = await recorrerPeriodo<VentaCruda>(SELECT_LISTADO, opts)
  return filas.map(aListada)
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Búsqueda puntual de ventas de cualquier fecha: por número exacto
 * (`id_venta` o `comprobante.numero`) o por cliente (`nombre`, `apellido`,
 * `nombre_completo`). Valida mínimo 3 caracteres y tope de 20 resultados con
 * Zod. No devuelve totales ni resumen.
 */
export async function buscarVentasPuntual(input: {
  q: string
  canal?: 'local' | 'revendedora'
  limite?: number
}): Promise<VentaListada[]> {
  const { q, canal, limite } = buscarVentasPuntualSchema.parse(input)
  const supabase = await createServerClient()

  const qOrSafe = q.replace(/[,()]/g, ' ').trim()
  const pat = `%${escaparPatronLike(qOrSafe)}%`

  const [compRes, cliRes] = await Promise.all([
    supabase
      .from('comprobante')
      .select('id_venta')
      .eq('numero', q)
      .limit(limite),
    qOrSafe.length >= 3
      ? supabase
          .from('cliente')
          .select('id_cliente')
          .or(`nombre.ilike.${pat},apellido.ilike.${pat},nombre_completo.ilike.${pat}`)
          .limit(50)
      : Promise.resolve({ data: [] as Array<{ id_cliente: string }>, error: null }),
  ])

  if (compRes.error) throw new Error(`buscarVentasPuntual: ${compRes.error.message}`)
  if (cliRes.error) throw new Error(`buscarVentasPuntual: ${cliRes.error.message}`)

  const idsVenta = new Set<string>(
    ((compRes.data ?? []) as Array<{ id_venta: string }>).map((c) => c.id_venta),
  )
  if (UUID_REGEX.test(q)) {
    idsVenta.add(q)
  }
  const idsCliente = ((cliRes.data ?? []) as Array<{ id_cliente: string }>).map(
    (c) => c.id_cliente,
  )

  if (idsVenta.size === 0 && idsCliente.length === 0) {
    return []
  }

  const orParts: string[] = []
  if (idsVenta.size > 0) orParts.push(`id_venta.in.(${[...idsVenta].join(',')})`)
  if (idsCliente.length > 0) orParts.push(`id_cliente.in.(${idsCliente.join(',')})`)

  let query = supabase
    .from('venta')
    .select(SELECT_LISTADO)
    .or(orParts.join(','))
    .order('fecha', { ascending: false })
    .limit(limite)

  if (canal) query = query.eq('canal', canal)

  const { data, error } = await query
  if (error) throw new Error(`buscarVentasPuntual: ${error.message}`)
  return ((data ?? []) as unknown as VentaCruda[]).map(aListada)
}

/**
 * Búsqueda exacta por número corrido de venta dentro del tenant, respetando
 * el filtro de canal si se indica.
 */
export async function buscarVentaPorNumero(input: {
  numero: number
  canal?: 'local' | 'revendedora'
}): Promise<VentaListada[]> {
  const supabase = await createServerClient()
  let query = supabase
    .from('venta')
    .select(SELECT_LISTADO)
    .eq('numero', input.numero)
    .limit(1)
  if (input.canal) query = query.eq('canal', input.canal)
  const { data, error } = await query
  if (error) throw new Error(`buscarVentaPorNumero: ${error.message}`)
  return ((data ?? []) as unknown as VentaCruda[]).map(aListada)
}

/**
 * Búsqueda puntual de ventas de cualquier fecha por ítem exacto (`idItem`) o
 * por producto (`idProducto` y `talle` opcional). Batch de 2 queries sin
 * `await` en bucle, mismo `SELECT_LISTADO`, ordenado por `fecha desc`, tope 20
 * y sin totales.
 */
export async function buscarVentasPorProductoOItem(input: {
  idItem?: string
  idProducto?: string
  talle?: string
  canal?: 'local' | 'revendedora'
  limite?: number
}): Promise<VentaListada[]> {
  const { idItem, idProducto, talle, canal, limite } = buscarVentasPorProductoSchema.parse(input)
  const supabase = await createServerClient()

  const selectParts = ['id_venta']
  if (talle) selectParts.push('item_producto!inner(talle)')
  if (canal) selectParts.push('venta!inner(canal)')

  let detQuery = supabase
    .from('detalle_venta')
    .select(selectParts.join(', '))
    .order('created_at', { ascending: false })
    .limit(200)

  if (idItem) detQuery = detQuery.eq('id_item', idItem)
  if (idProducto) detQuery = detQuery.eq('id_producto', idProducto)
  if (talle) detQuery = detQuery.eq('item_producto.talle', talle)
  if (canal) detQuery = detQuery.eq('venta.canal', canal)

  const detRes = await detQuery
  if (detRes.error) throw new Error(`buscarVentasPorProductoOItem: ${detRes.error.message}`)

  const idsVenta = [
    ...new Set(
      ((detRes.data ?? []) as unknown as Array<{ id_venta: string }>).map((d) => d.id_venta),
    ),
  ]

  if (idsVenta.length === 0) return []

  let query = supabase
    .from('venta')
    .select(SELECT_LISTADO)
    .in('id_venta', idsVenta)
    .order('fecha', { ascending: false })
    .limit(limite)

  if (canal) query = query.eq('canal', canal)

  const { data, error } = await query
  if (error) throw new Error(`buscarVentasPorProductoOItem: ${error.message}`)
  return ((data ?? []) as unknown as VentaCruda[]).map(aListada)
}

// Lista explícita, no '*': la Fase 3E de costos-por-columna mueve
// costo_snapshot y monto_ganancia a detalle_venta_costo y monto_proveedor a
// detalle_venta_rendicion.
const COLUMNAS_DETALLE_VENTA =
  'id_detalle_venta, id_tenant, id_venta, id_item, id_producto, id_proveedor, precio_venta, monto_gasto, tipo_ingreso_snapshot, desglose_reglas, id_rendicion, excluida_rendicion, porcentaje_comision_preview, monto_comision, id_liquidacion, excluida_liquidacion, created_at, detalle_venta_costo(costo_snapshot, monto_ganancia), detalle_venta_rendicion(monto_proveedor)'

export async function getVentaConDetalle(id: string): Promise<VentaConDetalle | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('venta')
    .select(`
      *,
      cliente:cliente(id_cliente, nombre, nombre_completo, telefono),
      revendedora:revendedora(id_revendedora, nombre, apellido),
      lineas:detalle_venta(
        ${COLUMNAS_DETALLE_VENTA},
        producto:producto(id_producto, nombre, sku),
        item:item_producto(qr_code, talle),
        devolucion:devolucion_venta(id_devolucion),
        cambio:cambio_venta(id_cambio, diferencia)
      ),
      comprobantes:comprobante(*),
      pagos:pago_venta(
        *,
        cuenta:cuenta_destino(id_cuenta_destino, nombre, tipo)
      )
    `)
    .eq('id_venta', id)
    .maybeSingle()
  if (error) throw new Error(`getVentaConDetalle: ${error.message}`)
  if (!data) return null

  const row = data as unknown as { lineas?: Array<Record<string, unknown>>; [k: string]: unknown }
  return {
    ...row,
    lineas: (row.lineas ?? []).map((l) => {
      const dvc = Array.isArray(l.detalle_venta_costo) ? l.detalle_venta_costo[0] : l.detalle_venta_costo
      const dvr = Array.isArray(l.detalle_venta_rendicion) ? l.detalle_venta_rendicion[0] : l.detalle_venta_rendicion
      const rawCosto = (dvc as { costo_snapshot?: number | string | null } | null | undefined)?.costo_snapshot
      const rawGan = (dvc as { monto_ganancia?: number | string | null } | null | undefined)?.monto_ganancia
      const rawProv = (dvr as { monto_proveedor?: number | string | null } | null | undefined)?.monto_proveedor
      const { detalle_venta_costo: _c, detalle_venta_rendicion: _r, ...rest } = l
      void _c
      void _r
      return {
        ...rest,
        costo_snapshot: rawCosto != null ? Number(rawCosto) : null,
        monto_ganancia: rawGan != null ? Number(rawGan) : null,
        monto_proveedor: rawProv != null ? Number(rawProv) : null,
      }
    }),
  } as unknown as VentaConDetalle
}

export function extraerSlugRpc(error: { message: string }): string {
  if (error.message.includes('modulo-revendedoras-deshabilitado')) {
    return 'modulo-revendedoras-deshabilitado'
  }
  const clean = error.message.replace(/^.*(?:sp_[a-z_]+):\s*/i, '').trim()
  const match = clean.match(/([a-z0-9_-]+)/)
  return match ? match[1] : clean
}

/**
 * Llama al RPC transaccional. Devuelve id_venta.
 * Errores del RPC se propagan tal cual (message = código semántico:
 * 'item-no-disponible', 'item-en-reserva', etc.).
 */
export async function spRegistrarVenta(input: RegistrarVentaInput): Promise<string> {
  if (input.lineas.length === 0) throw new Error('lineas-vacias')
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_registrar_venta', {
    p_lineas: input.lineas.map((l) => ({
      id_item: l.id_item,
      descuentos: l.descuentos ?? [],
    })) as unknown as object,
    p_forma_pago: input.forma_pago,
    p_id_cliente: input.id_cliente ?? null,
    p_id_reserva: input.id_reserva ?? null,
    p_observaciones: input.observaciones ?? null,
    // null = el SP arma un pago único contra la cuenta predeterminada.
    p_pagos: (input.pagos?.length
      ? input.pagos.map((p) => ({
          medio: p.medio,
          id_cuenta_destino: p.id_cuenta_destino,
          monto: p.monto,
          // Define qué fila del tarifario aplica (00057). El SP exige que
          // venga con `tarjeta_credito` y que NO venga con el resto.
          cuotas: p.cuotas ?? null,
          monto_recibido: p.monto_recibido ?? null,
          referencia: p.referencia ?? null,
        }))
      : null) as unknown as object,
    // null = venta sin financiación propia. El SP exige cliente si viene.
    p_financiacion: (input.financiacion
      ? {
          cuotas: input.financiacion.cuotas,
          primer_vencimiento: input.financiacion.primer_vencimiento,
        }
      : null) as unknown as object,
    // null = sin financiador declarado: el recargo se resuelve contra el
    // comodín. Con `propia`, el SP ignora cuenta y medio.
    p_financiador: (input.financiador
      ? {
          id_cuenta_destino: input.financiador.id_cuenta_destino ?? null,
          medio: input.financiador.medio ?? null,
          propia: input.financiador.propia ?? false,
        }
      : null) as unknown as object,
    p_canal: input.canal ?? 'local',
    p_id_revendedora: input.id_revendedora ?? null,
  })
  if (error) throw new Error(extraerSlugRpc(error))
  return data as string
}

export async function spAnularVenta(
  idVenta: string,
  motivo?: string,
): Promise<{ total_reintegrado: number; consignaciones_reabiertas: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_anular_venta', {
    p_id_venta: idVenta,
    p_motivo: motivo ?? null,
  })
  if (error) throw new Error(extraerSlugRpc(error))
  return data as { total_reintegrado: number; consignaciones_reabiertas: number }
}

export async function spCorregirVenta(input: {
  idVenta: string
  idCliente: string | null
  observaciones: string | null
}): Promise<void> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_corregir_venta', {
    p_id_venta: input.idVenta,
    p_id_cliente: input.idCliente,
    p_observaciones: input.observaciones,
  })
  if (error) throw new Error(errorDeRpc('sp_corregir_venta', error))
}

export async function spRegistrarDevolucionCliente(
  idDetalleVenta: string,
  motivo?: string,
  idCuentaReintegro?: string,
  medioReintegro?: MedioPago,
  fallada = false,
): Promise<{ reintegro: number; estado_item: 'disponible' | 'devuelto_cliente' }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_registrar_devolucion_cliente', {
    p_id_detalle_venta: idDetalleVenta,
    p_motivo: motivo ?? null,
    p_id_cuenta_reintegro: idCuentaReintegro ?? null,
    p_medio_reintegro: medioReintegro ?? null,
    p_estado_destino: fallada ? 'devuelto_cliente' : 'disponible',
  })
  if (error) throw new Error(extraerSlugRpc(error))
  return data as { reintegro: number; estado_item: 'disponible' | 'devuelto_cliente' }
}

export async function spRegistrarCambio(
  idDetalleOriginal: string,
  idItemEntregado: string,
  motivo?: string,
  medioCobro?: MedioPago,
  idCuentaDestino?: string,
  fallada = false,
): Promise<{
  id_cambio: string
  diferencia: number
  id_detalle_nuevo: string
  consignaciones_reabiertas: number
}> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_registrar_cambio', {
    p_id_detalle_original: idDetalleOriginal,
    p_id_item_entregado: idItemEntregado,
    p_motivo: motivo ?? null,
    p_medio_cobro: medioCobro ?? null,
    p_id_cuenta_destino: idCuentaDestino ?? null,
    p_estado_original: fallada ? 'devuelto_cliente' : 'disponible',
  })
  if (error) throw new Error(extraerSlugRpc(error))
  return data as {
    id_cambio: string
    diferencia: number
    id_detalle_nuevo: string
    consignaciones_reabiertas: number
  }
}

/**
 * Historial de compras de un cliente (útil para pantalla /clientes/[id]).
 */
export async function listVentasPorCliente(
  idCliente: string,
): Promise<VentaRow[]> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('venta')
    .select('*')
    .eq('id_cliente', idCliente)
    .order('fecha', { ascending: false })
  if (error) throw new Error(`listVentasPorCliente: ${error.message}`)
  return (data ?? []) as VentaRow[]
}

// Re-export types used by consumers
export type { FormaPago }
