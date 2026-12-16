'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession, type Session } from '@/lib/dal/session'
import { spTransicionItem } from '@/lib/dal/inventario/item'
import { spRegistrarAjusteInventario } from '@/lib/dal/consignaciones/consignacion'
import type { EstadoItem } from '@/lib/types/inventario'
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

export async function transicionItemAction(input: {
  idItem: string
  /**
   * QR del ítem, tal como viene en la URL canónica de la ficha (/inventario/ficha/[qr]).
   * Es la clave de la ruta de la ficha y `revalidatePath` trabaja sobre el pathname,
   * no sobre el `id_item`. La ficha siempre redirige al qr_code canónico de la unidad.
   */
  qr: string
  estadoHasta: EstadoItem
  tipoMovimiento: string
  referenciaId?: string | null
  referenciaTipo?: string | null
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    // El `qr` de más no llega al RPC: `spTransicionItem` mapea campo por campo.
    await spTransicionItem(input)
    // Antes esto decía `revalidatePath('/inventario/ficha')`, que NO es la
    // ficha del ítem: es la página de búsqueda estática que vive en ese path
    // exacto. La ficha es `/inventario/ficha/[qr]`, y un path plano nunca
    // matchea un segmento dinámico (ver `revalidatePath.md` §Parameters: con
    // segmento dinámico el `type` es obligatorio, o se pasa el path literal).
    // Mismo criterio que el resto del archivo, que pasa paths literales.
    revalidatePath(`/inventario/ficha/${input.qr}`)
    // Y faltaba el listado: una baja o una devolución cambia el stock, así que
    // `/inventario` quedaba viejo. Todas las demás transiciones de este archivo
    // ya lo revalidan.
    revalidatePath('/inventario')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

// ─── Ajuste de inventario (Etapa 6, §L86) ───────────────────────────

export async function registrarAjusteInventarioAction(input: {
  idItem: string
  cantidadSistema: number
  cantidadContada: number
  observaciones: string
  darDeBaja?: boolean
}): Promise<ActionResult<{ idMovimiento: string }>> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'inventario', 'editar')
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, reason: e.reason }
    throw e
  }
  if (!input.observaciones?.trim()) return { ok: false, reason: 'observaciones-requeridas' }
  try {
    const id = await spRegistrarAjusteInventario({
      idItem: input.idItem,
      cantidadSistema: input.cantidadSistema,
      cantidadContada: input.cantidadContada,
      observaciones: input.observaciones.trim(),
      darDeBaja: input.darDeBaja ?? false,
    })
    revalidatePath('/inventario/productos')
    revalidatePath('/inventario')
    return { ok: true, data: { idMovimiento: id } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
