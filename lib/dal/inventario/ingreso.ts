import 'server-only'
import {
  costoVigenteDeLinea,
  ultimaCorreccion,
} from '@/lib/inventario/dominio/correccion-costo'
import { createServerClient } from '@/lib/dal/supabase'
import { errorDeRpc } from '@/lib/dal/errors'
import { escaparPatronLike } from '@/lib/utils/patron-like'
import type {
  IngresoConResumen,
  IngresoMercaderiaDetalleRow,
  IngresoMercaderiaRow,
  ProveedorRow,
  TipoIngreso,
} from '@/lib/types/inventario'

/** Default page size for the paginated ingresos listing. */
export const INGRESOS_PAGE_SIZE = 50

/**
 * Listado de ingresos con resumen agregado (proveedor + totales).
 * Ordenado por fecha desc. Query única: cabecera + join proveedor +
 * aggregation de detalle en memoria (cantidad y costo).
 *
 * Pagina siempre: devuelve la página pedida (`page`, 1-based) + el total de
 * ingresos, para no traer todo el historial de una a la vista de lista.
 */
type IngresoResumenRaw = IngresoMercaderiaRow & {
  proveedor: Pick<ProveedorRow, 'id_proveedor' | 'nombre'> | null
  detalle: Array<{
    cantidad: number
    ingreso_detalle_costo?:
      | { costo_unitario?: number | string | null }
      | Array<{ costo_unitario?: number | string | null }>
      | null
    ingreso_detalle_costo_correccion?: Array<{
      costo_nuevo: number | string
      created_at: string
    }> | null
  }>
}

export const SELECT_RESUMEN_INGRESO = `
  *,
  proveedor:proveedor(id_proveedor, nombre),
  detalle:ingreso_mercaderia_detalle(
    cantidad,
    ingreso_detalle_costo(costo_unitario),
    ingreso_detalle_costo_correccion(costo_nuevo, created_at)
  )
`

/**
 * Resumen de cada ingreso para `listIngresosConResumen`:
 * suma el costo vigente de cada línea (última corrección si existe, sino el original).
 */
export function mapearIngresosConResumen(data: unknown[] | null | undefined): IngresoConResumen[] {
  return ((data ?? []) as IngresoResumenRaw[]).map((row) => {
    const detalle = (row.detalle ?? []).map((d) => {
      const embed = Array.isArray(d.ingreso_detalle_costo)
        ? d.ingreso_detalle_costo[0]
        : d.ingreso_detalle_costo
      const raw = embed?.costo_unitario
      const ultima = ultimaCorreccion(d.ingreso_detalle_costo_correccion)
      const costoEfectivo = costoVigenteDeLinea(
        raw == null ? null : Number(raw),
        ultima != null ? Number(ultima.costo_nuevo) : null,
      )
      return {
        cantidad: d.cantidad,
        costo_unitario: costoEfectivo,
      }
    })
    const total_cantidad = detalle.reduce((acc, d) => acc + Number(d.cantidad), 0)
    const costo_pendiente = detalle.some((d) => d.costo_unitario == null)
    const total_costo = costo_pendiente
      ? null
      : detalle.reduce((acc, d) => acc + Number(d.cantidad) * Number(d.costo_unitario), 0)
    const { detalle: _drop, ...rest } = row
    void _drop
    return {
      ...rest,
      total_lineas: detalle.length,
      total_cantidad,
      total_costo,
      costo_pendiente,
    }
  })
}

export interface FiltrosIngresos {
  /** Instante inicial inclusivo. */
  desde?: string
  /** Instante final EXCLUSIVO (arranque del día siguiente). */
  hastaExclusivo?: string
  idProveedor?: string
  tipoIngreso?: TipoIngreso
  confirmado?: boolean
  /** Busca por parte del número de remito. */
  remito?: string
}

/** Lo que se usa del builder: con su tipo completo, TypeScript no termina de resolverlo. */
interface ConsultaFiltrable {
  is(columna: string, valor: null): this
  eq(columna: string, valor: string | boolean): this
  gte(columna: string, valor: string): this
  lt(columna: string, valor: string): this
  ilike(columna: string, patron: string): this
}

/** Los mismos filtros para el listado y para sus totales: si difieren, no cierran. */
function filtrarIngresos<Q>(consulta: Q, f: FiltrosIngresos): Q {
  // Los cancelados se borran de verdad (00039); este filtro oculta cualquier
  // registro viejo que todavía tenga cancelado_at.
  let query = (consulta as ConsultaFiltrable).is('cancelado_at', null)
  if (f.desde) query = query.gte('fecha', f.desde)
  if (f.hastaExclusivo) query = query.lt('fecha', f.hastaExclusivo)
  if (f.idProveedor) query = query.eq('id_proveedor', f.idProveedor)
  if (f.tipoIngreso) query = query.eq('tipo_ingreso', f.tipoIngreso)
  if (f.confirmado !== undefined) query = query.eq('confirmado', f.confirmado)
  if (f.remito) query = query.ilike('numero_remito', `%${escaparPatronLike(f.remito)}%`)
  return query as Q
}

/** Cuántos ingresos siguen en borrador dentro de los filtros. */
export async function contarIngresosBorrador(
  filtros: Omit<FiltrosIngresos, 'confirmado'>,
): Promise<number> {
  const supabase = await createServerClient()
  const { count, error } = await filtrarIngresos(
    supabase.from('ingreso_mercaderia').select('id_ingreso', { count: 'exact', head: true }),
    { ...filtros, confirmado: false },
  )
  if (error) throw new Error(`contarIngresosBorrador: ${error.message}`)
  return count ?? 0
}

export async function listIngresosConResumen(
  opts?: FiltrosIngresos & { page?: number; pageSize?: number },
): Promise<{ rows: IngresoConResumen[]; total: number }> {
  const supabase = await createServerClient()
  const page = Math.max(1, opts?.page ?? 1)
  const pageSize = opts?.pageSize ?? INGRESOS_PAGE_SIZE
  const from = (page - 1) * pageSize

  const { data, error, count } = await filtrarIngresos(
    supabase.from('ingreso_mercaderia').select(SELECT_RESUMEN_INGRESO, { count: 'exact' }),
    opts ?? {},
  )
    .order('fecha', { ascending: false })
    // Desempate: con dos ingresos de la misma fecha, sin esto uno podría
    // repetirse o faltar entre una página y la siguiente.
    .order('id_ingreso', { ascending: false })
    .range(from, from + pageSize - 1)
  // PostgREST responde 416 si la página pedida ya no existe (link viejo, o se
  // canceló el último ingreso de la última página). No es una falla: no hay filas.
  if (error?.code === 'PGRST103') return { rows: [], total: 0 }
  if (error) throw new Error(`listIngresosConResumen: ${error.message}`)

  return { rows: mapearIngresosConResumen(data), total: count ?? 0 }
}

export async function getIngreso(id: string): Promise<
  | (IngresoMercaderiaRow & {
      proveedor: Pick<ProveedorRow, 'id_proveedor' | 'nombre' | 'telefono'> | null
      detalle: IngresoMercaderiaDetalleRow[]
    })
  | null
> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('ingreso_mercaderia')
    .select(`
      *,
      proveedor:proveedor(id_proveedor, nombre, telefono),
      detalle:ingreso_mercaderia_detalle(id_detalle, id_tenant, id_ingreso, id_producto,
        cantidad, talle, created_at,
        ingreso_detalle_costo(costo_unitario, costo_original_usd, cotizacion_aplicada, cotizacion_fecha_valor))
    `)
    .eq('id_ingreso', id)
    .maybeSingle()
  if (error) throw new Error(`getIngreso: ${error.message}`)
  if (!data) return null

  const row = data as unknown as {
    detalle?: Array<
      Omit<IngresoMercaderiaDetalleRow, 'costo_unitario'> & {
        ingreso_detalle_costo?: {
          costo_unitario?: number | string | null
          costo_original_usd?: number | string | null
          cotizacion_aplicada?: number | string | null
          cotizacion_fecha_valor?: string | null
        } | Array<{
          costo_unitario?: number | string | null
          costo_original_usd?: number | string | null
          cotizacion_aplicada?: number | string | null
          cotizacion_fecha_valor?: string | null
        }> | null
      }
    >
    [k: string]: unknown
  }

  const detalleAplanado = (row.detalle ?? []).map((d) => {
    const embed = Array.isArray(d.ingreso_detalle_costo) ? d.ingreso_detalle_costo[0] : d.ingreso_detalle_costo
    const rawCosto = embed?.costo_unitario
    const rawUsd = embed?.costo_original_usd
    const { ingreso_detalle_costo: _drop, ...rest } = d
    void _drop
    return {
      ...rest,
      costo_unitario: rawCosto != null ? Number(rawCosto) : null,
      costo_original_usd: rawUsd != null ? Number(rawUsd) : null,
    }
  })

  return {
    ...row,
    detalle: detalleAplanado,
  } as unknown as Awaited<ReturnType<typeof getIngreso>>
}

/**
 * Devuelve el `id_proveedor` de un ingreso, o `null` si no existe.
 */
export async function getProveedorDeIngreso(idIngreso: string): Promise<string | null> {
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('ingreso_mercaderia')
    .select('id_proveedor')
    .eq('id_ingreso', idIngreso)
    .maybeSingle<{ id_proveedor: string }>()
  if (error) throw new Error(`getProveedorDeIngreso: ${error.message}`)
  return data?.id_proveedor ?? null
}

const SLUGS_LIMPIOS_INGRESO_COMPLETO = [
  'remito-duplicado',
  'parte-remito-conflicto',
  'module-disabled',
  'no-permission',
  'ingreso-not-found',
  'ingreso-no-confirmado',
  'ingreso-ya-cancelado',
  'ingreso-sin-remito',
  'tipo-ingreso-invalido',
  'proveedor-requerido',
  'proveedor-not-found',
  'condicion-pago-invalida',
  'plazo-invalido',
  'moneda-invalida',
  'moneda-requerida',
  'moneda-ingreso-distinta',
  'producto-dado-de-baja',
] as const

/**
 * Alta atómica de ingreso completo (`sp_crear_ingreso_completo`): crea cabecera
 * (o resuelve nueva parte sobre `agregarAIngreso`), importa líneas/productos y
 * confirma generando los ítems físicos en una sola transacción.
 */
export async function spCrearIngresoCompleto(input: {
  idProveedor: string | null
  tipoIngreso: TipoIngreso
  numeroRemito?: string | null
  agregarAIngreso?: string | null
  observaciones?: string | null
  moneda?: string | null
  condicionPago?: string | null
  plazoDias?: number | null
  cotizacionAplicada?: number | null
  cotizacionFechaValor?: string | null
  ip?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
  lineas: Array<{
    esNuevo: boolean
    idProducto: string | null
    idCategoria: string | null
    nombre: string
    costoUnitario?: number | null
    costoOriginalUsd?: number | null
    partes: Array<{ talle: string | null; cantidad: number }>
  }>
}): Promise<{ idIngreso: string; itemsGenerados: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_crear_ingreso_completo', {
    p_id_proveedor: input.idProveedor ?? null,
    p_tipo_ingreso: input.tipoIngreso,
    p_numero_remito: input.numeroRemito ?? null,
    p_agregar_a_ingreso: input.agregarAIngreso ?? null,
    p_observaciones: input.observaciones ?? null,
    p_moneda: input.moneda ?? null,
    p_lineas: input.lineas,
    p_cotizacion_aplicada: input.cotizacionAplicada ?? null,
    p_cotizacion_fecha_valor: input.cotizacionFechaValor ?? null,
    p_ip: input.ip ?? null,
    p_condicion: input.condicionPago ?? null,
    p_plazo_dias: input.plazoDias ?? null,
    p_actualizar_precio: input.actualizarPrecio ?? false,
    p_huella_precios: input.huellaPrecios ?? null,
  })
  if (error) {
    const limpio = SLUGS_LIMPIOS_INGRESO_COMPLETO.find((s) => error.message.startsWith(s))
    if (limpio) throw new Error(error.message)
    throw new Error(errorDeRpc('sp_crear_ingreso_completo', error))
  }
  const r = (data ?? {}) as { id_ingreso?: string; items_generados?: number }
  return {
    idIngreso: r.id_ingreso ?? '',
    itemsGenerados: Number(r.items_generados ?? 0),
  }
}

export type DetalleImportado = {
  id_detalle: string
  id_producto: string
  nombre: string
  cantidad: number
  costo_unitario: number | null
  talle: string | null
}

/**
 * Import masivo de un remito en UNA transacción (sp_importar_remito):
 * crea productos + costos + detalle, o vincula existentes. Atómico y en
 * un solo round-trip. Devuelve los detalles creados para el optimista.
 */
export async function spImportarRemito(input: {
  idIngreso: string
  moneda?: string
  cotizacionAplicada?: number | null
  cotizacionFechaValor?: string | null
  ip?: string | null
  lineas: Array<{
    esNuevo: boolean
    idProducto: string | null
    idCategoria: string | null
    nombre: string
    costoUnitario?: number | null
    costoOriginalUsd?: number | null
    partes: Array<{ talle: string | null; cantidad: number }>
  }>
}): Promise<{ creados: number; vinculados: number; detalles: DetalleImportado[] }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_importar_remito', {
    p_id_ingreso: input.idIngreso,
    p_moneda: input.moneda ?? 'ARS',
    p_lineas: input.lineas,
    p_ip: input.ip ?? null,
    p_cotizacion_aplicada: input.cotizacionAplicada ?? null,
    p_cotizacion_fecha_valor: input.cotizacionFechaValor ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_importar_remito', error))
  const r = (data ?? {}) as {
    creados?: number
    vinculados?: number
    detalles?: DetalleImportado[]
  }
  return {
    creados: r.creados ?? 0,
    vinculados: r.vinculados ?? 0,
    detalles: r.detalles ?? [],
  }
}

/**
 * Completa costos de líneas pendientes (costo_unitario null) en ingresos confirmados.
 */
export async function spCompletarCostoIngreso(input: {
  idIngreso: string
  moneda?: string | null
  cotizacionAplicada?: number | null
  cotizacionFechaValor?: string | null
  lineas: Array<{ idDetalle: string; costoUnitario: number; costoOriginalUsd?: number | null }>
  ip?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<number> {
  const supabase = await createServerClient()
  const payloadLineas = input.lineas.map((l) => ({
    id_detalle: l.idDetalle,
    costo_unitario: l.costoUnitario,
    ...(l.costoOriginalUsd != null ? { costo_original_usd: l.costoOriginalUsd } : {}),
  }))
  const { data, error } = await supabase.rpc('sp_completar_costo_ingreso', {
    p_id_ingreso: input.idIngreso,
    p_lineas: payloadLineas,
    p_ip: input.ip ?? null,
    p_moneda: input.moneda ?? null,
    p_cotizacion_aplicada: input.cotizacionAplicada ?? null,
    p_cotizacion_fecha_valor: input.cotizacionFechaValor ?? null,
    p_actualizar_precio: input.actualizarPrecio ?? false,
    p_huella_precios: input.huellaPrecios ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_completar_costo_ingreso', error))
  return Number(data ?? 0)
}

/**
 * Cancela/revierte un ingreso (sp_cancelar_ingreso, atómico):
 *  - Borrador → elimina cabecera + detalle.
 *  - Confirmado → solo si todos los ítems siguen 'disponible'; los da de
 *    baja y marca el ingreso como cancelado. Falla si alguno se movió.
 */
export async function spCancelarIngreso(input: {
  idIngreso: string
  motivo?: string | null
}): Promise<{ modo: 'borrador' | 'confirmado'; items_baja: number; productos_eliminados: number }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_cancelar_ingreso', {
    p_id_ingreso: input.idIngreso,
    p_motivo: input.motivo ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_cancelar_ingreso', error))
  const r = (data ?? {}) as {
    modo?: 'borrador' | 'confirmado'
    items_baja?: number
    productos_eliminados?: number
  }
  return {
    modo: r.modo ?? 'confirmado',
    items_baja: r.items_baja ?? 0,
    productos_eliminados: r.productos_eliminados ?? 0,
  }
}

/**
 * Borra una línea del ingreso. `idIngreso` NO es decorativo: filtra por las dos
 * claves para que un id_detalle de otro ingreso no se pueda borrar pasándolo
 * por la action. La RLS acota al tenant, pero adentro del tenant no acota nada.
 */
export async function removeIngresoDetalle(
  idDetalle: string,
  idIngreso: string,
): Promise<void> {
  const supabase = await createServerClient()
  const { error, count } = await supabase
    .from('ingreso_mercaderia_detalle')
    .delete({ count: 'exact' })
    .eq('id_detalle', idDetalle)
    .eq('id_ingreso', idIngreso)
  if (error) throw new Error(`removeIngresoDetalle: ${error.message}`)
  // Sin filas borradas la línea no era de este ingreso (o no existe). Se
  // reporta en vez de devolver ok con un no-op silencioso.
  if ((count ?? 0) === 0) throw new Error('La línea no pertenece a este ingreso.')
}

/**
 * Confirma el ingreso: genera N item_producto (uno por unidad de cada línea),
 * cada uno con QR único (hex 24 chars). Devuelve la cantidad de items generados.
 * Idempotente: si ya está confirmado, devuelve 0.
 */
export async function spConfirmarIngreso(
  idIngreso: string,
  opts?: { actualizarPrecio?: boolean; huellaPrecios?: string | null },
): Promise<number> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_confirmar_ingreso', {
    p_id_ingreso: idIngreso,
    p_actualizar_precio: opts?.actualizarPrecio ?? false,
    p_huella_precios: opts?.huellaPrecios ?? null,
  })
  if (error) throw new Error(errorDeRpc('sp_confirmar_ingreso', error))
  return Number(data ?? 0)
}
