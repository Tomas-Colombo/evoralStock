'use server'

import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import {
  calcularPrecioConMargen,
  HUELLA_PRECIOS_VACIA,
  previsualizarPrecios,
  type FilaPrevisualizacionPrecio,
} from '@/lib/dal/precios/proyeccion'
import { verifySession } from '@/lib/dal/session'
import { extractErrorSlug } from '@/lib/dal/slug-error'
import { calcularPrecioMargenSchema, previsualizarPreciosSchema } from '@/lib/validation/precios'

export async function previsualizarPrecioMargenAction(
  input: unknown,
): Promise<{ ok: true; data: { precio: number | null } } | { ok: false; reason: string }> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'precios', 'ver_margenes')
  } catch (error) {
    if (error instanceof AuthorizationError) return { ok: false, reason: error.reason }
    throw error
  }

  const parsed = calcularPrecioMargenSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: 'payload-invalido' }
  }

  try {
    const precio = await calcularPrecioConMargen(parsed.data)
    return { ok: true, data: { precio } }
  } catch (error) {
    return { ok: false, reason: extractErrorSlug(error) }
  }
}

export interface ResumenPrevisualizacionPrecios {
  filas: FilaPrevisualizacionPrecio[]
  cambios: FilaPrevisualizacionPrecio[]
  primerosPrecios: FilaPrevisualizacionPrecio[]
  huella: string
}

export async function previsualizarPreciosAction(
  input: unknown,
): Promise<{ ok: true; data: ResumenPrevisualizacionPrecios } | { ok: false; reason: string }> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'precios', 'editar')
    await requireModuleRole(session, 'inventario', 'ver_costos')
    await requireModuleRole(session, 'precios', 'ver_margenes')
  } catch (error) {
    if (error instanceof AuthorizationError) return { ok: false, reason: error.reason }
    throw error
  }

  const parsed = previsualizarPreciosSchema.safeParse(input)
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message
    return {
      ok: false,
      reason: msg === 'demasiados-productos-en-un-batch' ? msg : 'payload-invalido',
    }
  }

  const { ids, costos, costosUsd, ...resto } = parsed.data
  let idsUnicos: string[] | undefined
  let costosUnicos: (number | null)[] | undefined
  let costosUsdUnicos: (number | null)[] | undefined

  if (ids) {
    const vistos = new Set<string>()
    idsUnicos = []
    if (costos) costosUnicos = []
    if (costosUsd) costosUsdUnicos = []
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      if (vistos.has(id)) continue
      vistos.add(id)
      idsUnicos.push(id)
      if (costosUnicos && costos) costosUnicos.push(costos[i])
      if (costosUsdUnicos && costosUsd) costosUsdUnicos.push(costosUsd[i])
    }
  }

  try {
    const filas = await previsualizarPrecios({
      ...resto,
      ids: idsUnicos,
      costos: costosUnicos,
      costosUsd: costosUsdUnicos,
    })
    const cambios = filas.filter((f) => f.cambia && !f.es_primer_precio)
    const primerosPrecios = filas.filter((f) => f.es_primer_precio)
    const huella = filas[0]?.huella ?? HUELLA_PRECIOS_VACIA
    return {
      ok: true,
      data: { filas, cambios, primerosPrecios, huella },
    }
  } catch (error) {
    return { ok: false, reason: extractErrorSlug(error) }
  }
}
