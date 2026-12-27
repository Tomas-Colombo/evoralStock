'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession, type Session } from '@/lib/dal/session'
import {
  createCategoriaSchema,
  updateCategoriaSchema,
} from '@/lib/validation/inventario'
import { extraerReasonZod } from '@/lib/validation/razon'
import {
  createCategoria,
  toggleCategoriaActiva,
  updateCategoria,
} from '@/lib/dal/inventario/categoria'
import { normalizarTalles } from '@/lib/inventario/dominio/talles'
import type { ActionResult } from './helpers'

async function guarded(
  accion: string,
): Promise<{ tenantId: string; userId: string; session: Session } | { error: string }> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'inventario', accion)
    return { tenantId: session.tenantId, userId: session.user.id, session }
  } catch (error) {
    if (error instanceof AuthorizationError) return { error: error.reason }
    throw error
  }
}

export async function createCategoriaAction(input: {
  nombre: string
  descripcion?: string | null
  talles?: string[]
  llevaPeso?: boolean
}): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = createCategoriaSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    const row = await createCategoria({
      tenantId: g.tenantId,
      nombre: parsed.data.nombre.trim(),
      descripcion: parsed.data.descripcion?.trim() || null,
      talles: normalizarTalles(parsed.data.talles),
      llevaPeso: parsed.data.llevaPeso,
    })
    revalidatePath('/inventario/categorias')
    revalidatePath('/inventario')
    return { ok: true, data: { id: row.id_categoria } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function updateCategoriaAction(
  id: string,
  patch: {
    nombre?: string
    descripcion?: string | null
    talles?: string[]
    lleva_peso?: boolean
  },
): Promise<ActionResult> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = updateCategoriaSchema.safeParse(patch)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    await updateCategoria(id, {
      ...(parsed.data.nombre !== undefined ? { nombre: parsed.data.nombre.trim() } : {}),
      ...(parsed.data.descripcion !== undefined
        ? { descripcion: parsed.data.descripcion?.trim() || null }
        : {}),
      ...(parsed.data.talles !== undefined ? { talles: normalizarTalles(parsed.data.talles) } : {}),
      ...(parsed.data.lleva_peso !== undefined ? { lleva_peso: parsed.data.lleva_peso } : {}),
    })
    revalidatePath('/inventario/categorias')
    revalidatePath('/inventario')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function toggleCategoriaActivaAction(input: {
  id: string
  activa: boolean
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    await toggleCategoriaActiva(input.id, input.activa)
    revalidatePath('/inventario/categorias')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
