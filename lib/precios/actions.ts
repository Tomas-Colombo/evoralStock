'use server'

import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { calcularPrecioConMargen } from '@/lib/dal/precios/proyeccion'
import { verifySession } from '@/lib/dal/session'
import { extractErrorSlug } from '@/lib/dal/slug-error'
import { calcularPrecioMargenSchema } from '@/lib/validation/precios'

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
