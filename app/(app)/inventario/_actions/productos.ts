'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { hasModuleAccess, requireModuleRole } from '@/lib/dal/guard'
import { verifySession, type Session } from '@/lib/dal/session'
import {
  createProductoSchema,
  updateProductoSchema,
  cambiarActivoProductoSchema,
  resolverProductoCodigoSchema,
} from '@/lib/validation/inventario'
import { extraerReasonZod } from '@/lib/validation/razon'
import { spSetProductoActivo, updateProducto } from '@/lib/dal/inventario/producto'
import { resolverCodigo } from '@/lib/dal/inventario/codigo'
import { idProductoDeCodigoResuelto } from '@/lib/inventario/dominio/codigo'
import { extractErrorSlug } from '@/lib/dal/slug-error'
import {
  type CotizacionVigente,
  leerCotizacionVigente,
} from '@/lib/dal/precios/cotizacion'
import { spAsignarTallesAProducto } from '@/lib/dal/inventario/item'
import { crearProducto } from '@/lib/inventario/aplicacion/crear-producto'
import { capacidades } from '@/lib/modulos/capacidades'
import { getClientIp } from '@/lib/utils/ip'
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

export async function createProductoAction(input: {
  idCategoria: string
  nombre: string
  sku?: string | null
  stockMinimo?: number
  descripcion?: string | null
  pesoGramos?: number | null
  costoInicial?: number | null
  moneda?: string | null
  condicionPago?: 'contado' | 'cuenta_corriente' | null
  plazoDias?: number | null
  // Proveedor opcional: si viene, el stock inicial se carga como un ingreso
  // dinámico (de compra o consignación según el proveedor) vinculado a ese
  // proveedor (igual que un ingreso de mercadería). Si va vacío, el stock se
  // crea con alta directa.
  idProveedor?: string | null
  // Stock inicial opcional: crea items físicos por talle. Si va vacío, el
  // producto se crea sin unidades (comportamiento anterior).
  stock?: Array<{ talle: string | null; cantidad: number }>
}): Promise<ActionResult<{ id: string; itemsCreados: number; cotizacionDesactualizada?: boolean }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = createProductoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  if (parsed.data.costoInicial != null && !hasModuleAccess(g.session, 'inventario', 'cargar_costos')) {
    return { ok: false, reason: 'sin-permiso-cargar-costos' }
  }

  const cap = capacidades(g.session.modulosHabilitados)
  if (parsed.data.condicionPago != null || parsed.data.plazoDias != null) {
    if (!cap.cuentaCorriente && parsed.data.condicionPago === 'cuenta_corriente') {
      return { ok: false, reason: 'module-disabled' }
    }
    if (!hasModuleAccess(g.session, 'cuenta_corriente', 'editar')) {
      return { ok: false, reason: 'no-permission' }
    }
  }

  const consignacionHabilitada = cap.consignacionProveedor
  const ip = await getClientIp()
  const res = await crearProducto({ ...parsed.data, consignacionHabilitada, ip })
  if (!res.ok) return res

  const { entroPorIngreso, ...data } = res.data
  if (entroPorIngreso) {
    revalidatePath('/inventario/ingresos')
  }
  revalidatePath('/inventario')
  return { ok: true, data }
}

export async function updateProductoAction(
  id: string,
  patch: {
    nombre?: string
    sku?: string | null
    descripcion?: string | null
    stock_minimo?: number
    id_categoria?: string
    peso_gramos?: number | null
  },
): Promise<ActionResult> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = updateProductoSchema.safeParse(patch)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    await updateProducto(id, parsed.data)
    revalidatePath('/inventario')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function cambiarActivoProductoAction(input: {
  idProducto: string
  activo: boolean
  motivoStock?: 'perdida' | 'error_carga' | null
  unidadesEsperadas?: number | null
  actualizarPrecio?: boolean
  huellaPrecios?: string | null
}): Promise<ActionResult<{ activo: boolean; unidadesDadasDeBaja: number; costoRevaluado: boolean }>> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = cambiarActivoProductoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    const ip = await getClientIp()
    const res = await spSetProductoActivo({
      idProducto: parsed.data.idProducto,
      activo: parsed.data.activo,
      motivoStock: parsed.data.motivoStock ?? null,
      unidadesEsperadas: parsed.data.unidadesEsperadas ?? null,
      ip,
      ...(parsed.data.actualizarPrecio !== undefined ? { actualizarPrecio: parsed.data.actualizarPrecio } : {}),
      ...(parsed.data.huellaPrecios !== undefined ? { huellaPrecios: parsed.data.huellaPrecios } : {}),
    })
    revalidatePath('/inventario')
    revalidatePath(`/inventario/productos/${parsed.data.idProducto}/ficha`)
    revalidatePath('/precios/control')
    return {
      ok: true,
      data: {
        activo: res.activo,
        unidadesDadasDeBaja: res.unidades_dadas_de_baja,
        costoRevaluado: res.costo_revaluado,
      },
    }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}

/**
 * Asigna talles retroactivamente a ítems que se ingresaron sin talle y
 * siguen `disponible`. El RPC valida el cupo (no puede exceder los
 * disponibles-sin-talle), asigna FIFO y registra ajuste + auditoría.
 */
export async function asignarTallesProductoAction(input: {
  idProducto: string
  distribucion: Array<{ talle: string; cantidad: number }>
}): Promise<ActionResult<{ actualizados: number }>> {
  const g = await guarded('editar')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    const { actualizados } = await spAsignarTallesAProducto(input)
    revalidatePath('/inventario')
    revalidatePath(`/inventario/productos/${input.idProducto}/ficha`)
    return { ok: true, data: { actualizados } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Lectura pura de la cotización vigente para visualización de formularios en inventario.
 * Autoriza con inventario.ver, no consulta al BCRA ni escribe en base de datos.
 */
export async function leerCotizacionVigenteAction(): Promise<
  ActionResult<CotizacionVigente | null>
> {
  const g = await guarded('ver')
  if ('error' in g) return { ok: false, reason: g.error }
  try {
    const cot = await leerCotizacionVigente()
    return { ok: true, data: cot }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function resolverProductoDeCodigoAction(
  input: unknown,
): Promise<ActionResult<{ idProducto: string }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const parsed = resolverProductoCodigoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: 'payload-invalido' }
  }

  try {
    const resuelto = await resolverCodigo(parsed.data.codigo, { nombre: false })
    if (!resuelto) {
      return { ok: false, reason: 'item-not-found' }
    }
    return { ok: true, data: { idProducto: idProductoDeCodigoResuelto(resuelto) } }
  } catch (e) {
    return { ok: false, reason: extractErrorSlug(e) }
  }
}
