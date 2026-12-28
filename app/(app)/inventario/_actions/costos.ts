'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import {
  type AvisosCorreccionIngresoContexto,
  type AvisosCorreccionProductoContexto,
  getAvisosCorreccionIngresoProducto,
  getAvisosCorreccionProducto,
  getContextoCorreccionProducto,
  type ResultadoCorreccionIngreso,
  spCorregirCostoIngresoProducto,
} from '@/lib/dal/inventario/correccion-costo'
import { spSetCostoProducto } from '@/lib/dal/inventario/producto'
import { verifySession } from '@/lib/dal/session'
import { resolverCorreccionProducto } from '@/lib/inventario/dominio/correccion-costo'
import { redondearCentavos } from '@/lib/utils/redondeo'
import {
  corregirCostoIngresoSchema,
  corregirCostoProductoSchema,
  leerAvisosIngresoSchema,
  leerAvisosProductoSchema,
} from '@/lib/validation/inventario'
import { extraerReasonZod } from '@/lib/validation/razon'
import type { ActionResult } from './helpers'

async function guardedCorreccion(): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const session = await verifySession()
    // DR-CORR-05: ambos caminos exigen crear + cargar_costos + ver_costos
    await requireModuleRole(session, 'inventario', 'crear')
    await requireModuleRole(session, 'inventario', 'cargar_costos')
    await requireModuleRole(session, 'inventario', 'ver_costos')
    return { ok: true }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { ok: false, reason: error.reason }
    }
    throw error
  }
}

function extraerSlug(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  const match = msg.match(/[a-z0-9]+(?:-[a-z0-9]+)+/)
  return match ? match[0] : 'error-consulta'
}

/**
 * Lee los avisos de consecuencias para corregir el costo de un producto (camino A).
 */
export async function leerAvisosCorreccionProductoAction(input: {
  idProducto: string
}): Promise<ActionResult<AvisosCorreccionProductoContexto>> {
  const g = await guardedCorreccion()
  if (!g.ok) return g

  const parsed = leerAvisosProductoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    const data = await getAvisosCorreccionProducto(parsed.data.idProducto)
    if (!data) return { ok: false, reason: 'producto-not-found' }
    return { ok: true, data }
  } catch (err) {
    return { ok: false, reason: extraerSlug(err) }
  }
}

/**
 * Lee los avisos de consecuencias para corregir el costo de un producto en un ingreso (camino B).
 */
export async function leerAvisosCorreccionIngresoAction(input: {
  idIngreso: string
  idProducto: string
}): Promise<ActionResult<AvisosCorreccionIngresoContexto>> {
  const g = await guardedCorreccion()
  if (!g.ok) return g

  const parsed = leerAvisosIngresoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    const data = await getAvisosCorreccionIngresoProducto(
      parsed.data.idIngreso,
      parsed.data.idProducto,
    )
    if (!data) return { ok: false, reason: 'ingreso-detalle-not-found' }
    return { ok: true, data }
  } catch (err) {
    return { ok: false, reason: extraerSlug(err) }
  }
}

/**
 * Camino A (REQ-CORR-01, REQ-CORR-07): corrige el costo vigente de un producto
 * reutilizando `sp_set_costo_producto`, validando existencia bajo RLS antes de
 * llamar al SP y comparando con el costo vigente en la moneda original.
 */
export async function corregirCostoProductoAction(input: {
  idProducto: string
  costo: number
  motivo?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<ActionResult> {
  const g = await guardedCorreccion()
  if (!g.ok) return g

  const parsed = corregirCostoProductoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const { idProducto, costo, motivo, actualizarPrecio, huellaPrecios } = parsed.data
  const montoRedondeado = redondearCentavos(costo)
  if (montoRedondeado <= 0) {
    return { ok: false, reason: 'costo-invalido' }
  }

  try {
    const ctx = await getContextoCorreccionProducto(idProducto)
    if (!ctx) {
      return { ok: false, reason: 'producto-not-found' }
    }

    const resuelto = resolverCorreccionProducto(ctx.vigente, montoRedondeado)
    if (!resuelto.ok) {
      return resuelto
    }

    const motivoFinal = motivo ? `corrección: ${motivo}` : 'corrección'
    const idCosto = await spSetCostoProducto({
      idProducto,
      motivo: motivoFinal,
      ...(actualizarPrecio !== undefined ? { actualizarPrecio } : {}),
      ...(huellaPrecios !== undefined ? { huellaPrecios } : {}),
      ...resuelto.costo,
    })

    if (!idCosto) {
      return { ok: false, reason: 'costo-invalido' }
    }

    revalidatePath('/inventario')
    revalidatePath(`/inventario/productos/${idProducto}/ficha`)
    revalidatePath('/precios')
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: extraerSlug(err) }
  }
}

/**
 * Camino B (REQ-CORR-02, REQ-CORR-03): corrige el costo de todas las líneas de
 * un producto dentro de un ingreso confirmado vía `sp_corregir_costo_ingreso_producto`.
 */
export async function corregirCostoIngresoAction(input: {
  idIngreso: string
  idProducto: string
  costo: number
  motivo?: string | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<ActionResult<ResultadoCorreccionIngreso>> {
  const g = await guardedCorreccion()
  if (!g.ok) return g

  const parsed = corregirCostoIngresoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const { idIngreso, idProducto, costo, motivo, actualizarPrecio, huellaPrecios } = parsed.data

  try {
    const data = await spCorregirCostoIngresoProducto({
      idIngreso,
      idProducto,
      costo,
      motivo,
      ...(actualizarPrecio !== undefined ? { actualizarPrecio } : {}),
      ...(huellaPrecios !== undefined ? { huellaPrecios } : {}),
    })

    revalidatePath('/inventario')
    revalidatePath(`/inventario/ingresos/${idIngreso}`)
    revalidatePath(`/inventario/productos/${idProducto}/ficha`)
    revalidatePath('/precios')
    return { ok: true, data }
  } catch (err) {
    return { ok: false, reason: extraerSlug(err) }
  }
}
