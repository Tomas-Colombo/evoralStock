'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { hasModuleAccess, requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import {
  getConflictosReglaMargen,
  spAplicarReglaMargen,
  spBajaReglaPrecio,
  spCreateReglaPrecio,
  spExtenderVigenciaRegla,
  spImpactoBajaRegla,
  spImpactoReglaMargen,
} from '@/lib/dal/precios/regla'
import {
  getCostoYPrecioProducto,
  getResumenAplicarPreciosFiltrados,
  spAplicarPreciosFiltrados,
  spRecalcularBatch,
  spRecalcularPrecioVenta,
} from '@/lib/dal/precios/resolucion'
import { resolverCodigo } from '@/lib/dal/inventario/codigo'
import { idProductoDeCodigoResuelto } from '@/lib/inventario/dominio/codigo'
import { z } from 'zod'
import type {
  AlcanceRegla,
  ConflictosReglaResult,
  FormaPago,
  ImpactoBajaRegla,
  ImpactoReglaCategoria,
  ResumenAplicarPreciosFiltrados,
  TipoRegla,
  TipoValorRegla,
} from '@/lib/types/precios'
import {
  aplicarPreciosFiltradosSchema,
  controlPreciosFiltroSchema,
  createReglaSchema,
  reglaIdSchema,
} from '@/lib/validation/precios'
import { resolverProductoCodigoSchema } from '@/lib/validation/inventario'
import { extractErrorSlug } from '@/lib/dal/slug-error'
import type { ActionResult, Guarded } from './helpers'

async function guarded(accion: string, modulo: string = 'precios'): Promise<Guarded> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, modulo, accion)
    return { ok: true, tenantId: session.tenantId, userId: session.user.id }
  } catch (error) {
    if (error instanceof AuthorizationError) return { ok: false, error: error.reason }
    throw error
  }
}

// ─── Reglas ──────────────────────────────────────────────────────────

export async function createReglaAction(input: {
  nombre: string
  tipo_regla: TipoRegla
  tipo_valor: TipoValorRegla
  valor: number
  alcance: AlcanceRegla
  id_producto?: string | null
  id_categoria?: string | null
  id_proveedor?: string | null
  forma_pago?: FormaPago | null
  prioridad?: number
  acumulable?: boolean
  fecha_inicio?: string | null
  fecha_hasta?: string | null
}): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }
  const parsed = createReglaSchema.safeParse(input)
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message
    return {
      ok: false,
      reason: firstMsg === 'regla-precio-fijo-invalida' ? 'regla-precio-fijo-invalida' : 'payload-invalido',
    }
  }
  if (parsed.data.tipo_regla === 'margen') {
    const gm = await guarded('ver_margenes')
    if (!gm.ok) return { ok: false, reason: gm.error }
  }
  try {
    const id = await spCreateReglaPrecio({
      ...parsed.data,
      forma_pago: (parsed.data.forma_pago ?? null) as FormaPago | null,
    })
    revalidatePath('/precios/reglas')
    revalidatePath('/precios/control')
    revalidatePath('/precios')
    return { ok: true, data: { id } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

export async function bajaReglaAction(idRegla: string): Promise<ActionResult> {
  const g = await guarded('eliminar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    await spBajaReglaPrecio(idRegla)
    revalidatePath('/precios/reglas')
    revalidatePath('/precios/control')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function extenderVigenciaReglaAction(input: {
  idRegla: string
  fechaHasta: string
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    await spExtenderVigenciaRegla(input.idRegla, input.fechaHasta)
    revalidatePath('/precios/reglas')
    revalidatePath('/precios/control')
    revalidatePath('/precios')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function impactoReglaAction(
  input: unknown,
): Promise<ActionResult<{ impacto: ImpactoReglaCategoria[] }>> {
  const g = await guarded('ver_margenes')
  if (!g.ok) return { ok: false, reason: g.error }

  const raw = typeof input === 'string' ? { idRegla: input } : input
  const parsed = reglaIdSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: 'payload-invalido' }
  }

  try {
    const impacto = await spImpactoReglaMargen(parsed.data.idRegla)
    return { ok: true, data: { impacto } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

export async function impactoBajaReglaAction(
  input: unknown,
): Promise<ActionResult<{ impacto: ImpactoBajaRegla }>> {
  const g = await guarded('ver_margenes')
  if (!g.ok) return { ok: false, reason: g.error }

  const raw = typeof input === 'string' ? { idRegla: input } : input
  const parsed = reglaIdSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: 'payload-invalido' }
  }

  try {
    const impacto = await spImpactoBajaRegla(parsed.data.idRegla)
    return { ok: true, data: { impacto } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

export async function aplicarReglaAction(
  input: unknown,
): Promise<ActionResult<{ recalculados: number }>> {
  const gEditar = await guarded('editar')
  if (!gEditar.ok) return { ok: false, reason: gEditar.error }

  const gCostos = await guarded('ver_costos', 'inventario')
  if (!gCostos.ok) return { ok: false, reason: gCostos.error }

  const gMargenes = await guarded('ver_margenes')
  if (!gMargenes.ok) return { ok: false, reason: gMargenes.error }

  const raw = typeof input === 'string' ? { idRegla: input } : input
  const parsed = reglaIdSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: 'payload-invalido' }
  }

  try {
    const recalculados = await spAplicarReglaMargen(parsed.data.idRegla)
    revalidatePath('/precios')
    revalidatePath('/precios/reglas')
    revalidatePath('/precios/control')
    return { ok: true, data: { recalculados } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

export async function resolverProductoDeCodigoAction(
  input: unknown,
): Promise<ActionResult<{ idProducto: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = resolverProductoCodigoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: 'payload-invalido' }
  }

  try {
    const resuelto = await resolverCodigo(parsed.data.codigo, { nombre: false })
    if (!resuelto) {
      return { ok: false, reason: 'item-not-found' }
    }
    const idProducto = idProductoDeCodigoResuelto(resuelto)
    return { ok: true, data: { idProducto } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

// ─── Recalcular precio ───────────────────────────────────────────────

export async function recalcularPrecioAction(
  idProducto: string,
): Promise<ActionResult<{ precio: number | null }>> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    const precio = await spRecalcularPrecioVenta(idProducto)
    revalidatePath('/precios/control')
    revalidatePath('/inventario/productos')
    return { ok: true, data: { precio } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function recalcularBatchAction(
  ids: string[],
): Promise<ActionResult<{ resultados: Record<string, number | null> }>> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  if (ids.length === 0) return { ok: false, reason: 'ids-vacios' }
  if (ids.length > 500)
    return { ok: false, reason: 'demasiados-productos-en-un-batch' }
  try {
    const resultados = await spRecalcularBatch(ids)
    revalidatePath('/precios/control')
    revalidatePath('/inventario/productos')
    return { ok: true, data: { resultados } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function resumenAplicarPreciosFiltradosAction(
  input: unknown,
): Promise<ActionResult<ResumenAplicarPreciosFiltrados>> {
  const gEditar = await guarded('editar')
  if (!gEditar.ok) return { ok: false, reason: gEditar.error }
  const gCostos = await guarded('ver_costos', 'inventario')
  if (!gCostos.ok) return { ok: false, reason: gCostos.error }
  const gMargenes = await guarded('ver_margenes')
  if (!gMargenes.ok) return { ok: false, reason: gMargenes.error }

  const parsed = controlPreciosFiltroSchema.safeParse(input)
  if (!parsed.success) return { ok: false, reason: 'payload-invalido' }

  try {
    const data = await getResumenAplicarPreciosFiltrados(parsed.data)
    return { ok: true, data }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

export async function aplicarPreciosFiltradosAction(
  input: unknown,
): Promise<ActionResult<{ aplicados: number }>> {
  const gEditar = await guarded('editar')
  if (!gEditar.ok) return { ok: false, reason: gEditar.error }
  const gCostos = await guarded('ver_costos', 'inventario')
  if (!gCostos.ok) return { ok: false, reason: gCostos.error }
  const gMargenes = await guarded('ver_margenes')
  if (!gMargenes.ok) return { ok: false, reason: gMargenes.error }

  const parsed = aplicarPreciosFiltradosSchema.safeParse(input)
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message
    return { ok: false, reason: first === 'precios-cambiaron' ? 'precios-cambiaron' : 'payload-invalido' }
  }

  try {
    const aplicados = await spAplicarPreciosFiltrados(parsed.data)
    revalidatePath('/precios/control')
    revalidatePath('/precios')
    revalidatePath('/inventario/productos')
    return { ok: true, data: { aplicados } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

const productoIdParamSchema = z.strictObject({
  idProducto: z.uuid('payload-invalido'),
})

export async function costoYPrecioProductoAction(
  input: unknown,
): Promise<ActionResult<{ costo: number | null; precio: number | null }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = productoIdParamSchema.safeParse(input)
  if (!parsed.success) return { ok: false, reason: 'payload-invalido' }

  try {
    const session = await verifySession()
    const puedeVerCostos = hasModuleAccess(session, 'inventario', 'ver_costos')
    const data = await getCostoYPrecioProducto(parsed.data.idProducto, puedeVerCostos)
    return { ok: true, data }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

const conflictosReglaSchema = z.strictObject({
  alcance: z.enum(['global', 'categoria', 'proveedor', 'producto'], { message: 'payload-invalido' }),
  idObjetivo: z.uuid('payload-invalido').nullable().optional(),
})

export async function conflictosReglaMargenAction(
  input: unknown,
): Promise<ActionResult<{ conflictos: ConflictosReglaResult }>> {
  const g = await guarded('ver_margenes')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = conflictosReglaSchema.safeParse(input)
  if (!parsed.success) return { ok: false, reason: 'payload-invalido' }

  try {
    const conflictos = await getConflictosReglaMargen(
      parsed.data.alcance,
      parsed.data.idObjetivo ?? null,
    )
    return { ok: true, data: { conflictos } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}
