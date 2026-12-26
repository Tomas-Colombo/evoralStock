'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import {
  cambiarCondicionIngreso,
  setCondicionProveedor,
} from '@/lib/dal/cuenta-corriente/condicion'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { getClientIp } from '@/lib/utils/ip'
import {
  cambiarCondicionIngresoSchema,
  setCondicionProveedorSchema,
} from '@/lib/validation/cuenta-corriente'
import { extraerReasonZod } from '@/lib/validation/inventario'

type ActionResult = { ok: true } | { ok: false; reason: string }

async function guardedEditar(): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'cuenta_corriente', 'editar')
    return { ok: true }
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, reason: e.reason }
    throw e
  }
}

export async function cambiarCondicionIngresoAction(
  raw: unknown,
): Promise<ActionResult> {
  const g = await guardedEditar()
  if (!g.ok) return g

  const parsed = cambiarCondicionIngresoSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const ip = await getClientIp()
  const res = await cambiarCondicionIngreso({
    idIngreso: parsed.data.idIngreso,
    condicion: parsed.data.condicion,
    plazoDias: parsed.data.plazoDias,
    ip,
  })
  if (!res.ok) return res

  revalidatePath('/cuenta-corriente', 'layout')
  revalidatePath('/inventario/ingresos')
  revalidatePath(`/inventario/ingresos/${parsed.data.idIngreso}`)
  revalidatePath('/proveedores')
  revalidatePath('/reportes')
  return { ok: true }
}

export async function setCondicionProveedorAction(
  raw: unknown,
): Promise<ActionResult> {
  const g = await guardedEditar()
  if (!g.ok) return g

  const parsed = setCondicionProveedorSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const ip = await getClientIp()
  const res = await setCondicionProveedor({
    idProveedor: parsed.data.idProveedor,
    condicion: parsed.data.condicion,
    plazoDias: parsed.data.plazoDias,
    moneda: parsed.data.moneda,
    ip,
  })
  if (!res.ok) return res

  revalidatePath('/cuenta-corriente', 'layout')
  revalidatePath(`/cuenta-corriente/${parsed.data.idProveedor}`)
  revalidatePath('/proveedores')
  revalidatePath(`/proveedores/${parsed.data.idProveedor}`)
  revalidatePath('/inventario/ingresos/nuevo')
  revalidatePath('/inventario/productos/nuevo')
  return { ok: true }
}
