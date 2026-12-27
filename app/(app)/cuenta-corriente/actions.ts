'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import {
  eliminarSaldoInicialProveedor,
  listCargosPendientesProveedor,
  registrarSaldoInicialProveedor,
} from '@/lib/dal/cuenta-corriente/cargo'
import {
  anularPagoProveedor,
  registrarPagoProveedor,
} from '@/lib/dal/cuenta-corriente/pago'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import { getClientIp } from '@/lib/utils/ip'
import type { CargoImputadoProveedor } from '@/lib/types/cuenta-corriente'
import {
  anularPagoProveedorSchema,
  buscarCargosPendientesSchema,
  eliminarSaldoInicialSchema,
  registrarPagoProveedorSchema,
  registrarSaldoInicialSchema,
} from '@/lib/validation/cuenta-corriente'
import { extraerReasonZod } from '@/lib/validation/inventario'

type ActionResult<T = unknown> =
  | { ok: true; data?: T }
  | { ok: false; reason: string }

async function guarded(
  accion: 'pagar' | 'editar',
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'cuenta_corriente', accion)
    return { ok: true }
  } catch (e) {
    if (e instanceof AuthorizationError) return { ok: false, reason: e.reason }
    throw e
  }
}

export async function registrarPagoProveedorAction(
  raw: unknown,
): Promise<ActionResult<{ idPago: string }>> {
  const g = await guarded('pagar')
  if (!g.ok) return g

  const parsed = registrarPagoProveedorSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const ip = await getClientIp()
  const res = await registrarPagoProveedor({
    idProveedor: parsed.data.idProveedor,
    fecha: parsed.data.fecha,
    monedaDeuda: parsed.data.monedaDeuda,
    monedaEntrega: parsed.data.monedaEntrega,
    montoEntrega: parsed.data.montoEntrega,
    cotizacion: parsed.data.cotizacion,
    medioPago: parsed.data.medioPago,
    idCuentaDestino: parsed.data.idCuentaDestino,
    referencia: parsed.data.referencia,
    idCargo: parsed.data.idCargo,
    idOperacion: parsed.data.idOperacion,
    ip,
  })
  if (!res.ok) return res

  revalidatePath('/cuenta-corriente', 'layout')
  revalidatePath(`/cuenta-corriente/${parsed.data.idProveedor}`)
  revalidatePath('/proveedores')
  revalidatePath(`/proveedores/${parsed.data.idProveedor}`)
  revalidatePath('/reportes')
  return { ok: true, data: { idPago: res.idPago } }
}

/** Facturas con saldo para el desplegable de "Registrar pago". Solo lee. */
export async function buscarCargosPendientesAction(
  raw: unknown,
): Promise<ActionResult<{ cargos: CargoImputadoProveedor[]; hayMas: boolean }>> {
  const g = await guarded('pagar')
  if (!g.ok) return g

  const parsed = buscarCargosPendientesSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }
  return { ok: true, data: await listCargosPendientesProveedor(parsed.data) }
}

export async function anularPagoProveedorAction(
  raw: unknown,
): Promise<ActionResult> {
  const g = await guarded('pagar')
  if (!g.ok) return g

  const parsed = anularPagoProveedorSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const ip = await getClientIp()
  const res = await anularPagoProveedor({
    idPago: parsed.data.idPago,
    motivo: parsed.data.motivo,
    ip,
  })
  if (!res.ok) return res

  revalidatePath('/cuenta-corriente', 'layout')
  revalidatePath('/proveedores')
  revalidatePath('/reportes')
  return { ok: true }
}

export async function registrarSaldoInicialProveedorAction(
  raw: unknown,
): Promise<ActionResult<{ idCargo: string }>> {
  const g = await guarded('editar')
  if (!g.ok) return g

  const parsed = registrarSaldoInicialSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const ip = await getClientIp()
  const res = await registrarSaldoInicialProveedor({
    idProveedor: parsed.data.idProveedor,
    moneda: parsed.data.moneda,
    monto: parsed.data.monto,
    fecha: parsed.data.fecha,
    fechaVencimiento: parsed.data.fechaVencimiento,
    ip,
  })
  if (!res.ok) return res

  revalidatePath('/cuenta-corriente', 'layout')
  revalidatePath(`/cuenta-corriente/${parsed.data.idProveedor}`)
  revalidatePath('/proveedores')
  revalidatePath(`/proveedores/${parsed.data.idProveedor}`)
  return { ok: true, data: { idCargo: res.idCargo } }
}

export async function eliminarSaldoInicialProveedorAction(
  raw: unknown,
): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return g

  const parsed = eliminarSaldoInicialSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  const ip = await getClientIp()
  const res = await eliminarSaldoInicialProveedor({
    idCargo: parsed.data.idCargo,
    ip,
  })
  if (!res.ok) return res

  revalidatePath('/cuenta-corriente', 'layout')
  revalidatePath('/proveedores')
  return { ok: true }
}
