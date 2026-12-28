'use server'

import { revalidatePath } from 'next/cache'
import { AuthorizationError } from '@/lib/dal/errors'
import { requireModuleRole } from '@/lib/dal/guard'
import { verifySession } from '@/lib/dal/session'
import {
  listPlanesCuotas,
  setPlanCuotasActivo,
  upsertPlanCuotas,
} from '@/lib/dal/precios/cuotas'
import {
  cerrarVigenciaRecargo,
  createRecargoCuotas,
  updateRecargoCuotas,
} from '@/lib/dal/precios/recargo'
import {
  CUOTAS_MAX,
  CUOTAS_MIN,
  type MedioPagoRecargo,
  type PlanCuotasRow,
  type TipoValorRecargo,
} from '@/lib/types/precios'
import { tipoValorRecargoSchema } from '@/lib/validation/precios'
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

// ─── Planes de cuotas ────────────────────────────────────────────────

/**
 * Las acciones de cuotas devuelven la lista completa ya refrescada: el modal
 * se abre sobre pantallas que ya tenían los planes en props (nueva regla,
 * nueva venta) y así se actualizan sin recargar la página.
 */
type PlanesResult = ActionResult<{ planes: PlanCuotasRow[] }>

/** Las páginas que consumen planes activos en su desplegable. */
function revalidarPlanes() {
  revalidatePath('/precios/reglas')
  revalidatePath('/precios/reglas/nueva')
  revalidatePath('/ventas/nueva')
}

export async function crearPlanCuotasAction(cuotas: number): Promise<PlanesResult> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }
  if (!Number.isInteger(cuotas) || cuotas < CUOTAS_MIN || cuotas > CUOTAS_MAX) {
    return { ok: false, reason: `cuotas-fuera-de-rango: ${CUOTAS_MIN}-${CUOTAS_MAX}` }
  }
  try {
    await upsertPlanCuotas(g.tenantId, cuotas)
    revalidarPlanes()
    return { ok: true, data: { planes: await listPlanesCuotas() } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function setPlanCuotasActivoAction(
  cuotas: number,
  activo: boolean,
): Promise<PlanesResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    await setPlanCuotasActivo(cuotas, activo)
    revalidarPlanes()
    return { ok: true, data: { planes: await listPlanesCuotas() } }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

// ─── Recargo por cuotas (00063) ──────────────────────────────────────
// La contracara del arancel: lo que se le cobra de más al cliente por pagar
// en partes. Mismas reglas de vigencia que el tarifario — no se borra nada,
// se cierra y se da de alta el reemplazo.

export async function crearRecargoCuotasAction(input: {
  cuotas: number
  idCuentaDestino?: string | null
  medio?: MedioPagoRecargo | null
  propia?: boolean
  tipoValor?: TipoValorRecargo
  valor: number
  notas?: string | null
}): Promise<ActionResult<{ id: string }>> {
  const g = await guarded('crear')
  if (!g.ok) return { ok: false, reason: g.error }
  const tvParsed = tipoValorRecargoSchema.safeParse(input.tipoValor ?? 'porcentaje')
  if (!tvParsed.success) {
    return { ok: false, reason: 'payload-invalido' }
  }
  if (!Number.isInteger(input.cuotas) || input.cuotas < CUOTAS_MIN || input.cuotas > CUOTAS_MAX) {
    return { ok: false, reason: 'cuotas-invalidas' }
  }
  if (!recargoValido(input.valor, tvParsed.data)) {
    return { ok: false, reason: 'valor-invalido' }
  }
  // Una fila no puede nombrar un procesador Y decir que financia el comercio:
  // el check de la tabla lo rechaza, pero el error de constraint no le dice
  // nada al operador. Se corta acá con un motivo legible.
  if (input.propia && (input.idCuentaDestino || input.medio)) {
    return { ok: false, reason: 'propia-con-procesador' }
  }
  try {
    const row = await createRecargoCuotas(g.tenantId, {
      cuotas: input.cuotas,
      idCuentaDestino: input.idCuentaDestino ?? null,
      medio: input.medio ?? null,
      propia: input.propia ?? false,
      tipoValor: input.tipoValor ?? 'porcentaje',
      valor: input.valor,
      notas: input.notas ?? null,
    })
    revalidarRecargos()
    return { ok: true, data: { id: row.id_recargo_cuotas } }
  } catch (e) {
    const msg = (e as Error).message
    // El unique index parcial de 00063 sólo mira las filas vigentes.
    if (msg.includes('recargo_cuotas_vigente_uk')) {
      return { ok: false, reason: 'recargo-duplicado' }
    }
    return { ok: false, reason: msg }
  }
}

/** Corrección de una fila mal cargada. Para un cambio real, cerrar y dar de alta. */
export async function actualizarRecargoCuotasAction(input: {
  id: string
  tipoValor?: TipoValorRecargo
  valor?: number
  notas?: string | null
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  if (input.tipoValor !== undefined && !tipoValorRecargoSchema.safeParse(input.tipoValor).success) {
    return { ok: false, reason: 'payload-invalido' }
  }
  if (
    input.valor !== undefined &&
    !recargoValido(input.valor, input.tipoValor ?? 'porcentaje')
  ) {
    return { ok: false, reason: 'valor-invalido' }
  }
  try {
    await updateRecargoCuotas(input.id, {
      ...(input.tipoValor !== undefined ? { tipo_valor: input.tipoValor } : {}),
      ...(input.valor !== undefined ? { valor: input.valor } : {}),
      ...(input.notas !== undefined ? { notas: input.notas } : {}),
    })
    revalidarRecargos()
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

export async function cerrarVigenciaRecargoAction(input: {
  id: string
  hasta: string
}): Promise<ActionResult> {
  const g = await guarded('editar')
  if (!g.ok) return { ok: false, reason: g.error }
  try {
    await cerrarVigenciaRecargo(input.id, input.hasta)
    revalidarRecargos()
    return { ok: true }
  } catch (e) {
    return { ok: false, reason: (e as Error).message }
  }
}

/**
 * Un porcentaje no puede pasar de 100 (sería más que duplicar el precio, y en
 * la práctica siempre es un cero de más). El monto fijo no tiene tope, pero
 * tampoco puede ser negativo: eso sería un descuento, que es otra cosa.
 */
function recargoValido(valor: number, tipo: TipoValorRecargo): boolean {
  if (!Number.isFinite(valor) || valor < 0) return false
  return tipo !== 'porcentaje' || valor <= 100
}

function revalidarRecargos(): void {
  revalidatePath('/precios/cuentas')
  // El recargo cambia el PRECIO, así que el carrito abierto queda viejo.
  revalidatePath('/ventas/nueva')
}
