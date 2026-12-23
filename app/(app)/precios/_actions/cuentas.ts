'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import {
  spCrearCuentaDestino,
  spMarcarCuentaPredeterminada,
  updateCuentaDestino,
} from '@/lib/dal/ventas/cuenta-destino'
import {
  cerrarVigenciaArancel,
  createArancelCobro,
  updateArancelCobro,
} from '@/lib/dal/ventas/arancel'
import { crearCuentaDestinoSchema, diasAcreditacionValidos } from '@/lib/validation/precios'
import { extraerReasonZod } from '@/lib/validation/inventario'
import { getClientIp } from '@/lib/utils/ip'
import type { MedioPago, TipoCuentaDestino } from '@/lib/types/ventas'
import { hoyISO } from '@/lib/utils/hoy'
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

// ─── Cuentas destino ─────────────────────────────────────────────────

/**
 * Alta atómica de cuenta destino con sus retenciones y aranceles iniciales.
 */
export async function crearCuentaDestinoAction(input: {
  nombre: string
  tipo: TipoCuentaDestino
  titular?: string | null
  identificador?: string | null
  retenciones?: {
    ret_iva_pct: number
    ret_ganancias_pct: number
    ret_iibb_pct: number
    imp_deb_cred_pct: number
  }
  aranceles?: Array<{
    medio: MedioPago
    arancelPct: number
    ivaArancelPct: number
    diasAcreditacion: number
  }>
}): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }

  const parsed = crearCuentaDestinoSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, reason: extraerReasonZod(parsed.error) }
  }

  try {
    const ip = await getClientIp()
    const id = await spCrearCuentaDestino({
      nombre: parsed.data.nombre,
      tipo: parsed.data.tipo,
      titular: parsed.data.titular,
      identificador: parsed.data.identificador,
      retenciones: parsed.data.retenciones,
      aranceles: parsed.data.aranceles,
      ip,
    })
    revalidatePath('/precios/cuentas')
    revalidatePath('/ventas/nueva')
    return { ok: true, data: { id } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function actualizarCuentaDestinoAction(input: {
  id: string
  patch: {
    nombre?: string
    tipo?: TipoCuentaDestino
    titular?: string | null
    identificador?: string | null
    activo?: boolean
    ret_iva_pct?: number
    ret_ganancias_pct?: number
    ret_iibb_pct?: number
    imp_deb_cred_pct?: number
  }
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  for (const pct of [
    input.patch.ret_iva_pct,
    input.patch.ret_ganancias_pct,
    input.patch.ret_iibb_pct,
    input.patch.imp_deb_cred_pct,
  ]) {
    if (pct !== undefined && !porcentajeValido(pct)) {
      return { ok: false, reason: 'porcentaje-invalido' }
    }
  }
  try {
    await updateCuentaDestino(input.id, input.patch)
    revalidatePath('/precios/cuentas')
    revalidatePath('/ventas/nueva')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

// ─── Aranceles de cobro (00057) ──────────────────────────────────────

/** Un porcentaje de arancel/retención: no negativo y no mayor a 100. */
function porcentajeValido(n: number): boolean {
  return Number.isFinite(n) && n >= 0 && n <= 100
}

export async function crearArancelCobroAction(input: {
  idCuentaDestino: string
  medio: MedioPago
  cuotas?: number | null
  arancelPct: number
  ivaArancelPct?: number
  diasAcreditacion?: number
  notas?: string | null
}): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }
  if (!porcentajeValido(input.arancelPct)) return { ok: false, reason: 'porcentaje-invalido' }
  if (input.ivaArancelPct !== undefined && !porcentajeValido(input.ivaArancelPct)) {
    return { ok: false, reason: 'porcentaje-invalido' }
  }
  if (input.diasAcreditacion !== undefined && !diasAcreditacionValidos(input.diasAcreditacion)) {
    return { ok: false, reason: 'dias-invalidos' }
  }
  // El plan de cuotas sólo tiene sentido en crédito: en cualquier otro medio
  // haría que el lookup del tarifario no matchee nunca.
  if (input.cuotas != null && input.medio !== 'tarjeta_credito') {
    return { ok: false, reason: 'cuotas-medio-invalido' }
  }
  try {
    const row = await createArancelCobro(g.tenantId, {
      id_cuenta_destino: input.idCuentaDestino,
      medio: input.medio,
      cuotas: input.cuotas ?? null,
      arancel_pct: input.arancelPct,
      iva_arancel_pct: input.ivaArancelPct,
      dias_acreditacion: input.diasAcreditacion,
      notas: input.notas ?? null,
    })
    revalidatePath('/precios/cuentas')
    revalidatePath('/ventas/nueva')
    return { ok: true, data: { id: row.id_arancel_cobro } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function actualizarArancelCobroAction(input: {
  id: string
  patch: {
    arancel_pct?: number
    iva_arancel_pct?: number
    dias_acreditacion?: number
    notas?: string | null
  }
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  if (input.patch.arancel_pct !== undefined && !porcentajeValido(input.patch.arancel_pct)) {
    return { ok: false, reason: 'porcentaje-invalido' }
  }
  if (
    input.patch.iva_arancel_pct !== undefined &&
    !porcentajeValido(input.patch.iva_arancel_pct)
  ) {
    return { ok: false, reason: 'porcentaje-invalido' }
  }
  if (
    input.patch.dias_acreditacion !== undefined &&
    !diasAcreditacionValidos(input.patch.dias_acreditacion)
  ) {
    return { ok: false, reason: 'dias-invalidos' }
  }
  try {
    await updateArancelCobro(input.id, input.patch)
    revalidatePath('/precios/cuentas')
    revalidatePath('/ventas/nueva')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function cerrarVigenciaArancelAction(input: {
  id: string
  hasta?: string
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    // `toISOString()` daba la fecha UTC: de noche en Argentina cerraba la
    // vigencia con el día siguiente.
    await cerrarVigenciaArancel(input.id, input.hasta ?? hoyISO())
    revalidatePath('/precios/cuentas')
    revalidatePath('/ventas/nueva')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function marcarCuentaPredeterminadaAction(input: {
  id: string
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    const ip = await getClientIp()
    await spMarcarCuentaPredeterminada(input.id, ip)
    revalidatePath('/precios/cuentas')
    revalidatePath('/ventas/nueva')
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}
