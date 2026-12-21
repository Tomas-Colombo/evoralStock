'use server'

import {
  spCrearEtiquetaPlantilla,
  spEditarEtiquetaPlantilla,
  spEliminarEtiquetaPlantilla,
  spMarcarEtiquetaPlantillaPredeterminada,
  spSetEtiquetaConfig,
} from '@/lib/dal/etiquetas/etiquetas'
import {
  crearEtiquetaPlantillaSchema,
  editarEtiquetaPlantillaSchema,
  eliminarEtiquetaPlantillaSchema,
  etiquetaConfigSchema,
  marcarEtiquetaPlantillaPredeterminadaSchema,
} from '@/lib/validation/etiquetas'

import { revalidatePath } from 'next/cache'
import { spSetAnchoTicket } from '@/lib/dal/configuracion/ticket'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { cambiarPasswordUsuario } from '@/lib/dal/auth/password'
import {
  getRol,
  inviteUsuario,
  spAsignarRol,
  spCreateRol,
  spDeleteRol,
  spEliminarUsuario,
  quitarLogoTenant,
  spToggleUsuarioActivo,
  spUpdateRol,
  subirLogoTenant,
} from '@/lib/dal/administracion/administracion'
import { falloDeValidacion } from '@/lib/validation/fallo'
import {
  anchoTicketSchema,
  compactarPermisos,
  createRolSchema,
  deleteRolSchema,
  updateRolSchema,
  updateTenantLogoSchema,
  cambiarPasswordSchema,
} from '@/lib/validation/administracion'
import { eliminarUsuarioSchema, invitarUsuarioSchema } from '@/lib/validation/acceso'
import type { UsuarioEstado } from '@/lib/types/administracion'
import { Session } from '@/lib/dal/session'
import { capacidades, modulosDePermisoVisibles } from '@/lib/modulos/capacidades'

type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; reason: string; campo?: string }
type Guarded =
  | { ok: true; session: Session; tenantId: string; userId: string }
  | { ok: false; error: string }

async function guarded(accion: string): Promise<Guarded> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'administracion', accion)
    return { ok: true, session, tenantId: session.tenantId, userId: session.user.id }
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, error: e.reason }
    throw e
  }
}

export async function toggleUsuarioEstadoAction(input: {
  idUsuario: string
  estado: UsuarioEstado
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    await spToggleUsuarioActivo(input.idUsuario, input.estado)
    revalidatePath('/administracion/usuarios')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function eliminarUsuarioAction(input: unknown): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  const parsed = eliminarUsuarioSchema.safeParse(input)
  if (!parsed.success) {
    return falloDeValidacion(parsed.error)
  }
  try {
    await spEliminarUsuario(parsed.data.idUsuario)
    revalidatePath('/administracion/usuarios')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function invitarUsuarioAction(
  raw: unknown,
): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = invitarUsuarioSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    const res = await inviteUsuario({
      tenantId: g.tenantId,
      email: parsed.data.email,
      nombreCompleto: parsed.data.nombreCompleto,
      idRol: parsed.data.idRol,
      password: parsed.data.password,
    })
    revalidatePath('/administracion/usuarios')
    return { ok: true, data: res }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function asignarRolAction(input: {
  idUsuario: string
  idRol: string
  nombreCompleto?: string
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    await spAsignarRol(input.idUsuario, input.idRol, input.nombreCompleto)
    revalidatePath('/administracion/usuarios')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function createRolAction(input: {
  nombre: string
  permisos: Record<string, string[]>
}): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }

  const cap = capacidades(g.session.modulosHabilitados)
  const modulosVisibles = modulosDePermisoVisibles(cap)
  const parsed = createRolSchema(modulosVisibles).safeParse(input)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    const id = await spCreateRol({
      nombre: parsed.data.nombre,
      permisos: compactarPermisos(parsed.data.permisos),
    })
    revalidatePath('/administracion')
    return { ok: true, data: { id } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function updateRolAction(input: {
  idRol: string
  nombre: string
  permisos: Record<string, string[]>
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }

  const cap = capacidades(g.session.modulosHabilitados)
  const modulosVisibles = modulosDePermisoVisibles(cap)
  const parsed = updateRolSchema(modulosVisibles).safeParse(input)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    // Si el rol ya tenía permisos guardados de módulos hoy apagados (no visibles),
    // los preservamos para no borrarlos al editar el rol. Al reactivar el módulo,
    // el tenant recuperará esos permisos intactos (REQ-MODOP-09).
    const rolActual = await getRol(parsed.data.idRol)
    const permisosPreservados: Record<string, string[]> = {}
    if (rolActual?.permisos) {
      for (const [mod, acc] of Object.entries(rolActual.permisos)) {
        if (!modulosVisibles.includes(mod)) {
          permisosPreservados[mod] = acc
        }
      }
    }

    const permisosFinales = {
      ...permisosPreservados,
      ...parsed.data.permisos,
    }

    await spUpdateRol({
      idRol: parsed.data.idRol,
      nombre: parsed.data.nombre,
      permisos: compactarPermisos(permisosFinales),
    })
    revalidatePath('/administracion')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function deleteRolAction(input: { idRol: string }): Promise<ActionResult> {
  const g = await guarded('eliminar')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = deleteRolSchema.safeParse(input)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    await spDeleteRol(parsed.data.idRol)
    revalidatePath('/administracion')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function setEtiquetaConfigAction(raw: unknown): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = etiquetaConfigSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    await spSetEtiquetaConfig(parsed.data)
    revalidatePath('/administracion')
    revalidatePath('/inventario/imprimir-etiquetas')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function setAnchoTicketAction(raw: unknown): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = anchoTicketSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    await spSetAnchoTicket(parsed.data.anchoMm)
    revalidatePath('/administracion')
    revalidatePath('/ventas', 'layout')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function crearEtiquetaPlantillaAction(
  raw: unknown,
): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = crearEtiquetaPlantillaSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    const id = await spCrearEtiquetaPlantilla(parsed.data)
    revalidatePath('/administracion')
    revalidatePath('/inventario/imprimir-etiquetas')
    return { ok: true, data: { id } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function editarEtiquetaPlantillaAction(raw: unknown): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = editarEtiquetaPlantillaSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    await spEditarEtiquetaPlantilla(parsed.data)
    revalidatePath('/administracion')
    revalidatePath('/inventario/imprimir-etiquetas')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function marcarEtiquetaPlantillaPredeterminadaAction(raw: unknown): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = marcarEtiquetaPlantillaPredeterminadaSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    await spMarcarEtiquetaPlantillaPredeterminada(parsed.data.id)
    revalidatePath('/administracion')
    revalidatePath('/inventario/imprimir-etiquetas')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function eliminarEtiquetaPlantillaAction(raw: unknown): Promise<ActionResult> {
  const g = await guarded('eliminar')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = eliminarEtiquetaPlantillaSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    await spEliminarEtiquetaPlantilla(parsed.data.id)
    revalidatePath('/administracion')
    revalidatePath('/inventario/imprimir-etiquetas')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function updateTenantLogoAction(
  raw: unknown,
): Promise<ActionResult<{ logoUrl: string }>> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }

  // El tipo dice FormData, pero el POST lo arma cualquiera: si no lo es, el
  // schema recibe `undefined` y responde `logo-invalido`.
  const logo = raw instanceof FormData ? raw.get('logo') : undefined
  const parsed = updateTenantLogoSchema.safeParse({ logo })
  if (!parsed.success) return falloDeValidacion(parsed.error)

  try {
    const logoUrl = await subirLogoTenant(g.tenantId, parsed.data.logo)
    revalidatePath('/', 'layout')
    return { ok: true, data: { logoUrl } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function quitarTenantLogoAction(): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }

  try {
    await quitarLogoTenant(g.tenantId)
    revalidatePath('/', 'layout')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function cambiarMiPasswordAction(
  raw: unknown,
): Promise<ActionResult> {
  const g = await guarded('ver')
  if (!g.ok) return { ok: false, reason: g.error }

  const session = await verifySession()

  const parsed = cambiarPasswordSchema.safeParse(raw)
  if (!parsed.success) return falloDeValidacion(parsed.error)

  return cambiarPasswordUsuario({
    idUsuario: session.user.id,
    email: session.user.email,
    passwordActual: parsed.data.passwordActual,
    passwordNuevo: parsed.data.passwordNuevo,
  })
}
