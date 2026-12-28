import 'server-only'

import { createServerClient } from '@/lib/dal/supabase'
import { errorDeRpc } from '@/lib/dal/errors'
import {
  costoVigenteDeLinea,
  esUsdConOriginal,
  ultimaCorreccion,
} from '@/lib/inventario/dominio/correccion-costo'
import type { CostoProductoVigente } from '@/lib/types/inventario'

export interface ContextoCorreccionProducto {
  idProducto: string
  vigente: CostoProductoVigente | null
}

export interface CorreccionCostoDetalle {
  idCorreccion: string
  idDetalle: string
  moneda: 'ARS' | 'USD'
  costoAnterior: number
  costoNuevo: number
  costoAnteriorUsd: number | null
  costoNuevoUsd: number | null
  cotizacionAplicada: number | null
  motivo: string | null
  createdAt: string
  usuarioNombre: string | null
}

export interface AvisosCorreccionProductoContexto {
  moneda: 'ARS' | 'USD'
  costoActual: number | null
  cotizacionAplicada: number | null
  usdSinOriginal: boolean
  unidadesACambiar: number
  unidadesVendidas: number
  unidadesConsignacion: number
}

export interface AvisosCorreccionIngresoContexto {
  tipoIngreso: 'compra' | 'consignacion'
  unidadesACambiar: number
  unidadesVendidas: number
  lineasEnIngreso: number
  moneda: 'ARS' | 'USD'
  costoActual: number | null
  cotizacionIngreso: number | null
  cotizacionProducto: number | null
  actualizaCostoProducto: boolean
  usdSinOriginal: boolean
}

export interface ResultadoCorreccionIngreso {
  lineasCorregidas: number
  unidadesActualizadas: number
  unidadesVendidas: number
  costoProductoActualizado: boolean
}

const ESTADOS_REVALUABLES = ['disponible', 'reservado', 'en_revendedora'] as const

function num(v: number | string | null | undefined): number | null {
  if (v === null || v === undefined) return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Lee el producto y su costo vigente bajo RLS antes de mutar desde la ficha
 * (REQ-CORR-01 N2: evita llamar al SP con un id de otro tenant).
 */
export async function getContextoCorreccionProducto(
  idProducto: string,
): Promise<ContextoCorreccionProducto | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('producto')
    .select(
      'id_producto, costo_producto(costo, moneda, costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor, vigente_hasta)',
    )
    .eq('id_producto', idProducto)
    .maybeSingle()

  if (error) throw new Error(`getContextoCorreccionProducto: ${error.message}`)
  if (!data) return null

  const row = data as {
    id_producto: string
    costo_producto?: Array<{
      costo: number | string
      moneda: string
      costo_original_usd: number | string | null
      cotizacion_aplicada: number | string | null
      cotizacion_fecha_valor: string | null
      vigente_hasta: string | null
    }> | null
  }

  const vigenteRow = (row.costo_producto ?? []).find((c) => c.vigente_hasta === null) ?? null
  const vigente: CostoProductoVigente | null = vigenteRow
    ? {
        costo: num(vigenteRow.costo) ?? 0,
        moneda: vigenteRow.moneda === 'USD' ? 'USD' : 'ARS',
        costoOriginalUsd: num(vigenteRow.costo_original_usd),
        cotizacionAplicada: num(vigenteRow.cotizacion_aplicada),
        cotizacionFechaValor: vigenteRow.cotizacion_fecha_valor ?? null,
      }
    : null

  return {
    idProducto: row.id_producto,
    vigente,
  }
}

/**
 * Lectura de avisos para la ficha del producto (camino A, REQ-CORR-05):
 * conteos ejecutados en Postgres con `{ count: 'exact', head: true }` para no
 * truncar en `max_rows` (1000).
 */
export async function getAvisosCorreccionProducto(
  idProducto: string,
): Promise<AvisosCorreccionProductoContexto | null> {
  const ctx = await getContextoCorreccionProducto(idProducto)
  if (!ctx) return null

  const supabase = await createServerClient()
  const [resCompraSinVender, resCompraVendidas, resConsignacionSinVender] = await Promise.all([
    supabase
      .from('item_producto')
      .select('id_item', { count: 'exact', head: true })
      .eq('id_producto', idProducto)
      .eq('tipo_ingreso', 'compra')
      .in('estado_item', [...ESTADOS_REVALUABLES]),
    supabase
      .from('item_producto')
      .select('id_item', { count: 'exact', head: true })
      .eq('id_producto', idProducto)
      .eq('tipo_ingreso', 'compra')
      .eq('estado_item', 'vendido'),
    supabase
      .from('item_producto')
      .select('id_item', { count: 'exact', head: true })
      .eq('id_producto', idProducto)
      .eq('tipo_ingreso', 'consignacion')
      .in('estado_item', [...ESTADOS_REVALUABLES]),
  ])

  if (resCompraSinVender.error) {
    throw new Error(`getAvisosCorreccionProducto(compra): ${resCompraSinVender.error.message}`)
  }
  if (resCompraVendidas.error) {
    throw new Error(`getAvisosCorreccionProducto(vendidas): ${resCompraVendidas.error.message}`)
  }
  if (resConsignacionSinVender.error) {
    throw new Error(
      `getAvisosCorreccionProducto(consignacion): ${resConsignacionSinVender.error.message}`,
    )
  }

  const vigente = ctx.vigente
  const usdConOriginal = esUsdConOriginal(vigente)
  const usdSinOriginal = Boolean(
    vigente != null && vigente.moneda === 'USD' && vigente.costoOriginalUsd == null,
  )

  return {
    moneda: usdConOriginal ? 'USD' : 'ARS',
    costoActual: vigente ? (usdConOriginal ? vigente.costoOriginalUsd : vigente.costo) : null,
    cotizacionAplicada: usdConOriginal ? vigente.cotizacionAplicada : null,
    usdSinOriginal,
    unidadesACambiar: resCompraSinVender.count ?? 0,
    unidadesVendidas: resCompraVendidas.count ?? 0,
    unidadesConsignacion: resConsignacionSinVender.count ?? 0,
  }
}

/**
 * Llama al SP transaccional `sp_corregir_costo_ingreso_producto` (camino B).
 */
export async function spCorregirCostoIngresoProducto(input: {
  idIngreso: string
  idProducto: string
  costo: number
  motivo: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<ResultadoCorreccionIngreso> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_corregir_costo_ingreso_producto', {
    p_id_ingreso: input.idIngreso,
    p_id_producto: input.idProducto,
    p_costo: input.costo,
    p_motivo: input.motivo,
    p_actualizar_precio: input.actualizarPrecio ?? false,
    p_huella_precios: input.huellaPrecios ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_corregir_costo_ingreso_producto', error))

  const res = (data ?? {}) as {
    lineas_corregidas?: number
    unidades_actualizadas?: number
    unidades_vendidas?: number
    costo_producto_actualizado?: boolean
  }

  return {
    lineasCorregidas: res.lineas_corregidas ?? 0,
    unidadesActualizadas: res.unidades_actualizadas ?? 0,
    unidadesVendidas: res.unidades_vendidas ?? 0,
    costoProductoActualizado: Boolean(res.costo_producto_actualizado),
  }
}

/**
 * Batch para el detalle del ingreso: obtiene la última corrección de todas las
 * líneas indicadas en una sola consulta (sin `await` dentro de un `for`).
 * Si el rol no tiene `inventario.ver_costos`, la policy RLS devuelve 0 filas.
 */
export async function getUltimasCorreccionesIngreso(
  idDetalles: string[],
): Promise<Map<string, CorreccionCostoDetalle>> {
  const resultado = new Map<string, CorreccionCostoDetalle>()
  const ids = Array.from(new Set(idDetalles.filter(Boolean))).slice(0, 500)
  if (ids.length === 0) return resultado

  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('ingreso_detalle_costo_correccion')
    .select(
      'id_correccion, id_detalle, moneda, costo_anterior, costo_nuevo, costo_anterior_usd, costo_nuevo_usd, cotizacion_aplicada, motivo, created_at, usuario:usuario(nombre_completo)',
    )
    .in('id_detalle', ids)
    .order('created_at', { ascending: false })

  if (error) throw new Error(`getUltimasCorreccionesIngreso: ${error.message}`)

  for (const row of (data ?? []) as Array<{
    id_correccion: string
    id_detalle: string
    moneda: string
    costo_anterior: number | string
    costo_nuevo: number | string
    costo_anterior_usd: number | string | null
    costo_nuevo_usd: number | string | null
    cotizacion_aplicada: number | string | null
    motivo: string | null
    created_at: string
    usuario?: { nombre_completo?: string | null } | Array<{ nombre_completo?: string | null }> | null
  }>) {
    if (resultado.has(row.id_detalle)) continue
    const usr = Array.isArray(row.usuario) ? row.usuario[0] : row.usuario
    resultado.set(row.id_detalle, {
      idCorreccion: row.id_correccion,
      idDetalle: row.id_detalle,
      moneda: row.moneda === 'USD' ? 'USD' : 'ARS',
      costoAnterior: num(row.costo_anterior) ?? 0,
      costoNuevo: num(row.costo_nuevo) ?? 0,
      costoAnteriorUsd: num(row.costo_anterior_usd),
      costoNuevoUsd: num(row.costo_nuevo_usd),
      cotizacionAplicada: num(row.cotizacion_aplicada),
      motivo: row.motivo ?? null,
      createdAt: row.created_at,
      usuarioNombre: usr?.nombre_completo ?? null,
    })
  }

  return resultado
}

/**
 * Lectura para armar los avisos de REQ-CORR-05 por producto dentro de un ingreso
 * confirmado: usa la última corrección si existe y cuenta unidades en Postgres
 * con `{ count: 'exact', head: true }` para no truncar en `max_rows` (1000).
 */
export async function getAvisosCorreccionIngresoProducto(
  idIngreso: string,
  idProducto: string,
): Promise<AvisosCorreccionIngresoContexto | null> {
  const supabase = await createServerClient()

  // 1. Líneas de este producto en este ingreso + cabecera + costo vigente del producto
  const [resLineas, resCostoProd] = await Promise.all([
    supabase
      .from('ingreso_mercaderia_detalle')
      .select(
        'id_detalle, ingreso_mercaderia!inner(id_ingreso, confirmado, tipo_ingreso, fecha, created_at), ingreso_detalle_costo(costo_unitario, costo_original_usd, cotizacion_aplicada), ingreso_detalle_costo_correccion(costo_nuevo, costo_nuevo_usd, created_at)',
      )
      .eq('id_ingreso', idIngreso)
      .eq('id_producto', idProducto),
    supabase
      .from('costo_producto')
      .select('moneda, cotizacion_aplicada, vigente_hasta')
      .eq('id_producto', idProducto)
      .is('vigente_hasta', null)
      .maybeSingle(),
  ])

  if (resLineas.error) throw new Error(`getAvisosCorreccionIngresoProducto: ${resLineas.error.message}`)
  if (resCostoProd.error) throw new Error(`getAvisosCorreccionIngresoProducto(cp): ${resCostoProd.error.message}`)

  const lineasIngreso = (resLineas.data ?? []) as Array<{
    id_detalle: string
    ingreso_mercaderia:
      | { id_ingreso: string; confirmado: boolean; tipo_ingreso: string; fecha: string; created_at: string }
      | Array<{ id_ingreso: string; confirmado: boolean; tipo_ingreso: string; fecha: string; created_at: string }>
    ingreso_detalle_costo?:
      | {
          costo_unitario: number | string
          costo_original_usd: number | string | null
          cotizacion_aplicada: number | string | null
        }
      | Array<{
          costo_unitario: number | string
          costo_original_usd: number | string | null
          cotizacion_aplicada: number | string | null
        }>
      | null
    ingreso_detalle_costo_correccion?: Array<{
      costo_nuevo: number | string
      costo_nuevo_usd: number | string | null
      created_at: string
    }> | null
  }>

  if (lineasIngreso.length === 0) return null

  const cabActualRaw = lineasIngreso[0].ingreso_mercaderia
  const cabActual = Array.isArray(cabActualRaw) ? cabActualRaw[0] : cabActualRaw
  if (!cabActual) return null

  const costoRaw = lineasIngreso[0].ingreso_detalle_costo
  const primerCosto = Array.isArray(costoRaw) ? costoRaw[0] : costoRaw

  const esUsd = Boolean(
    primerCosto && primerCosto.costo_original_usd != null && primerCosto.cotizacion_aplicada != null,
  )
  const usdSinOriginal = Boolean(
    primerCosto && primerCosto.costo_original_usd == null && primerCosto.cotizacion_aplicada != null,
  )

  const cotizacionIngreso = esUsd ? num(primerCosto?.cotizacion_aplicada) : null

  // Último costo corregido (si existe) sobre el costo original de la línea
  const correcciones = lineasIngreso.flatMap((l) => l.ingreso_detalle_costo_correccion ?? [])
  const ultimaCorr = ultimaCorreccion(correcciones)

  const costoActual = esUsd
    ? costoVigenteDeLinea(num(primerCosto?.costo_original_usd), num(ultimaCorr?.costo_nuevo_usd))
    : costoVigenteDeLinea(num(primerCosto?.costo_unitario), num(ultimaCorr?.costo_nuevo))

  // 2. ¿Existe algún ingreso confirmado con costo posterior? (acotado a fecha >= actual, sin traer toda la historia)
  const { data: posteriores, error: errPost } = await supabase
    .from('ingreso_mercaderia_detalle')
    .select(
      'id_ingreso, ingreso_mercaderia!inner(id_ingreso, confirmado, fecha, created_at), ingreso_detalle_costo!inner(id_detalle)',
    )
    .eq('id_producto', idProducto)
    .neq('id_ingreso', idIngreso)
    .eq('ingreso_mercaderia.confirmado', true)
    .gte('ingreso_mercaderia.fecha', cabActual.fecha)
    .limit(50)

  if (errPost) throw new Error(`getAvisosCorreccionIngresoProducto(post): ${errPost.message}`)

  const hayPosteriorConCosto = (posteriores ?? []).some((d) => {
    const cab = Array.isArray(d.ingreso_mercaderia) ? d.ingreso_mercaderia[0] : d.ingreso_mercaderia
    if (!cab) return false
    if (cab.fecha > cabActual.fecha) return true
    if (cab.fecha === cabActual.fecha && cab.created_at > cabActual.created_at) return true
    return (
      cab.fecha === cabActual.fecha &&
      cab.created_at === cabActual.created_at &&
      cab.id_ingreso > cabActual.id_ingreso
    )
  })

  const actualizaCostoProducto = !hayPosteriorConCosto
  const esConsignacion = cabActual.tipo_ingreso === 'consignacion'

  // 3. Conteos en Postgres sin límite de max_rows
  const queryVendidas = supabase
    .from('item_producto')
    .select('id_item', { count: 'exact', head: true })
    .eq('id_ingreso', idIngreso)
    .eq('id_producto', idProducto)
    .eq('estado_item', 'vendido')

  const queryACambiar = esConsignacion
    ? supabase
        .from('item_producto')
        .select('id_item', { count: 'exact', head: true })
        .eq('id_ingreso', idIngreso)
        .eq('id_producto', idProducto)
        .in('estado_item', [...ESTADOS_REVALUABLES])
    : actualizaCostoProducto
      ? supabase
          .from('item_producto')
          .select('id_item', { count: 'exact', head: true })
          .eq('id_producto', idProducto)
          .eq('tipo_ingreso', 'compra')
          .in('estado_item', [...ESTADOS_REVALUABLES])
      : null

  const [resVendidas, resACambiar] = await Promise.all([
    queryVendidas,
    queryACambiar ?? Promise.resolve({ count: 0, error: null }),
  ])

  if (resVendidas.error) {
    throw new Error(`getAvisosCorreccionIngresoProducto(vendidas): ${resVendidas.error.message}`)
  }
  if (resACambiar.error) {
    throw new Error(`getAvisosCorreccionIngresoProducto(cambiar): ${resACambiar.error.message}`)
  }

  const cpVigente = resCostoProd.data as {
    moneda: string
    cotizacion_aplicada: number | string | null
  } | null
  const cotizacionProducto =
    esUsd && cpVigente?.moneda === 'USD' && cpVigente.cotizacion_aplicada != null
      ? num(cpVigente.cotizacion_aplicada)
      : cotizacionIngreso

  return {
    tipoIngreso: esConsignacion ? 'consignacion' : 'compra',
    unidadesACambiar: resACambiar.count ?? 0,
    unidadesVendidas: resVendidas.count ?? 0,
    lineasEnIngreso: lineasIngreso.length,
    moneda: esUsd ? 'USD' : 'ARS',
    costoActual,
    cotizacionIngreso,
    cotizacionProducto,
    actualizaCostoProducto,
    usdSinOriginal,
  }
}
