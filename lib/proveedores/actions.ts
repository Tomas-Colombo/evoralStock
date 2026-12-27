'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession, type Session } from '@/lib/dal/session'
import { capacidades, tiposProveedorPermitidos } from '@/lib/modulos/capacidades'
import { proveedorAltaSchema } from '@/lib/validation/inventario'
import { extraerReasonZod } from '@/lib/validation/razon'
import { crearProveedor } from '@/lib/dal/inventario/proveedor'
import type { CondicionHabitual } from '@/lib/types/cuenta-corriente'
import type { TipoProveedor } from '@/lib/types/inventario'
import { getClientIp } from '@/lib/utils/ip'

type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; reason: string }

// proveedores no existe como permiso: el alta se autoriza contra inventario (docs/modulos.md).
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

export async function createProveedorAction(input: {
  nombre: string
  tipo: TipoProveedor
  telefono?: string | null
  email?: string | null
  cuit?: string | null
  dias_rotacion?: number | null
  notas?: string | null
  condicionHabitual?: CondicionHabitual | null
}): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if ('error' in g) return { ok: false, reason: g.error }

  const cap = capacidades(g.session.modulosHabilitados)
  const tipos = tiposProveedorPermitidos(cap)
  const schema = proveedorAltaSchema(tipos)
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  // Dar de alta un proveedor no alcanza para fijar cómo se le paga.
  const condicionHabitual = parsed.data.condicionHabitual ?? null
  if (condicionHabitual) {
    try {
      await requireModuleRole(g.session, 'cuenta_corriente', 'editar')
    } catch (error) {
      if (error instanceof AuthorizationError) return { ok: false, reason: error.reason }
      throw error
    }
  }

  const res = await crearProveedor({
    nombre: parsed.data.nombre.trim(),
    tipo: parsed.data.tipo,
    telefono: parsed.data.telefono?.trim() || null,
    email: parsed.data.email?.trim() || null,
    cuit: parsed.data.cuit?.trim() || null,
    dias_rotacion: parsed.data.dias_rotacion ?? null,
    notas: parsed.data.notas?.trim() || null,
    condicionHabitual,
    ip: await getClientIp(),
  })
  if (!res.ok) {
    if (res.reason.includes('module-disabled')) return { ok: false, reason: 'module-disabled' }
    return res
  }

  revalidatePath('/proveedores')
  if (condicionHabitual) {
    revalidatePath('/cuenta-corriente', 'layout')
    revalidatePath('/inventario/ingresos/nuevo')
    revalidatePath('/inventario/productos/nuevo')
  }
  return { ok: true, data: { id: res.idProveedor } }
}
