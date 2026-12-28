'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import {
  actualizarCotizacionSchema,
  cambiarModoCotizacionSchema,
} from '@/lib/validation/cotizacion'
import {
  getCotizacionVigente,
  rfPrevisualizarRevaluacionUsd,
  sincronizarCotizacionBcra,
  spRevaluarCostosUsd,
  spSetCotizacionManual,
  spSetModoCotizacion,
  type ResumenRevaluacionUsd,
} from '@/lib/dal/precios/cotizacion'
import { getClientIp } from '@/lib/utils/ip'

type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; reason: string }

const emptyPayloadSchema = z.strictObject({})
const revaluarCostosUsdSchema = z.strictObject({
  actualizarPrecio: z.boolean().optional(),
  huellaPrecios: z.string().nullable().optional(),
  cotizacionEsperada: z.number().positive().nullable().optional(),
})

/**
 * Server Action: Fija cotización manual y cambia el modo a 'manual'.
 * 3 compuertas: requireModuleRole('precios', 'editar_cotizacion') -> Zod -> DAL.
 */
export async function actualizarCotizacionManualAction(
  rawInput: unknown,
): Promise<ActionResult> {
  try {
    // 1. Autorización
    const session = await verifySession()
    await requireModuleRole(session, 'precios', 'editar_cotizacion')

    // 2. Validación Zod
    const parsed = actualizarCotizacionSchema.safeParse(rawInput)
    if (!parsed.success) {
      return { ok: false, reason: 'cotizacion-manual-invalida' }
    }

    const ip = await getClientIp()

    // 3. Mutación en DAL
    await spSetCotizacionManual({ valor: parsed.data.valor, ip })

    revalidatePath('/precios')
    revalidatePath('/precios/cotizacion')
    return { ok: true }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { ok: false, reason: error.reason }
    }
    return { ok: false, reason: (error as Error).message }
  }
}

/**
 * Server Action: Cambia el modo de cotización ('automatica' | 'manual').
 * 3 compuertas: requireModuleRole('precios', 'editar_cotizacion') -> Zod -> DAL.
 */
export async function cambiarModoCotizacionAction(
  rawInput: unknown,
): Promise<ActionResult> {
  try {
    // 1. Autorización
    const session = await verifySession()
    await requireModuleRole(session, 'precios', 'editar_cotizacion')

    // 2. Validación Zod
    const parsed = cambiarModoCotizacionSchema.safeParse(rawInput)
    if (!parsed.success) {
      return { ok: false, reason: 'modo-cotizacion-invalido' }
    }

    const ip = await getClientIp()

    // 3. Mutación en DAL
    await spSetModoCotizacion({ modo: parsed.data.modo, ip })

    revalidatePath('/precios')
    revalidatePath('/precios/cotizacion')
    return { ok: true }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { ok: false, reason: error.reason }
    }
    return { ok: false, reason: (error as Error).message }
  }
}

/**
 * Server Action: Fuerza la sincronización de la cotización oficial con la API del BCRA.
 * 3 compuertas: requireModuleRole('precios', 'editar_cotizacion') -> Zod -> DAL.
 */
export async function sincronizarCotizacionBcraAction(
  rawInput?: unknown,
): Promise<ActionResult> {
  try {
    // 1. Autorización
    const session = await verifySession()
    await requireModuleRole(session, 'precios', 'editar_cotizacion')

    // 2. Validación Zod
    const parsed = emptyPayloadSchema.safeParse(rawInput ?? {})
    if (!parsed.success) {
      return { ok: false, reason: 'payload-invalido' }
    }

    // 3. Mutación en DAL
    const res = await sincronizarCotizacionBcra()
    if (!res.ok) {
      return { ok: false, reason: res.reason }
    }

    revalidatePath('/precios')
    revalidatePath('/precios/cotizacion')
    return { ok: true }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { ok: false, reason: error.reason }
    }
    return { ok: false, reason: (error as Error).message }
  }
}

export async function previsualizarRevaluacionUsdAction(
  rawInput?: unknown,
): Promise<ActionResult<ResumenRevaluacionUsd>> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'precios', 'editar_cotizacion')
    await requireModuleRole(session, 'inventario', 'ver_costos')

    const parsed = emptyPayloadSchema.safeParse(rawInput ?? {})
    if (!parsed.success) {
      return { ok: false, reason: 'payload-invalido' }
    }

    const cotizacion = await getCotizacionVigente()
    if (cotizacion.desactualizada) {
      return { ok: false, reason: 'cotizacion-desactualizada' }
    }

    const data = await rfPrevisualizarRevaluacionUsd()
    return { ok: true, data }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { ok: false, reason: error.reason }
    }
    return { ok: false, reason: (error as Error).message }
  }
}

/**
 * Server Action: Revalúa masivamente los costos vigentes en USD al tipo de cambio actual.
 * 3 compuertas: requireModuleRole('precios', 'editar_cotizacion') -> Zod -> DAL.
 * Consulta primero getCotizacionVigente() (que contacta al BCRA si es necesario) y luego ejecuta el SP.
 */
export async function revaluarCostosUsdAction(
  rawInput?: unknown,
): Promise<ActionResult<{ revaluados: number; omitidos_sin_original: number; sin_cambios: number }>> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'precios', 'editar_cotizacion')

    const parsed = revaluarCostosUsdSchema.safeParse(rawInput ?? {})
    if (!parsed.success) {
      return { ok: false, reason: 'payload-invalido' }
    }

    const cotizacion = await getCotizacionVigente()
    if (cotizacion.desactualizada) {
      return { ok: false, reason: 'cotizacion-desactualizada' }
    }

    const ip = await getClientIp()
    const dalParams: Parameters<typeof spRevaluarCostosUsd>[0] = { ip }
    if (parsed.data.actualizarPrecio !== undefined) {
      dalParams.actualizarPrecio = parsed.data.actualizarPrecio
    }
    if (parsed.data.huellaPrecios !== undefined) {
      dalParams.huellaPrecios = parsed.data.huellaPrecios
    }
    if (parsed.data.cotizacionEsperada !== undefined) {
      dalParams.cotizacionEsperada = parsed.data.cotizacionEsperada
    }

    const data = await spRevaluarCostosUsd(dalParams)

    revalidatePath('/precios')
    revalidatePath('/precios/control')
    revalidatePath('/inventario')
    return { ok: true, data }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return { ok: false, reason: error.reason }
    }
    return { ok: false, reason: (error as Error).message }
  }
}
