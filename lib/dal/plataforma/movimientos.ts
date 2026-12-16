import 'server-only'

import { createServiceClient } from '@/lib/dal/supabase'
import { requireSuperAdmin } from '@/lib/dal/plataforma/guard'
import type {
  RegistrarCargoInput,
  RegistrarPagoInput,
  AnularMovimientoInput,
} from '@/lib/validation/plataforma'
import { extraerSlugError, type MutationResult } from './slug-error'

/**
 * REQ-SA-04: Registrar cargo a tenant.
 */
export async function registrarCargo(
  input: RegistrarCargoInput,
): Promise<MutationResult<{ id: string }>> {
  const actor = await requireSuperAdmin()
  const supabase = createServiceClient()

  const { data, error } = await supabase.rpc('sp_registrar_cargo_tenant', {
    p_id_tenant: input.idTenant,
    p_periodo: input.periodo,
    p_monto: input.monto,
    p_concepto: input.concepto,
    p_created_by: actor.id,
  })

  if (error) {
    return { ok: false, reason: extraerSlugError(error) }
  }

  return { ok: true, data: { id: data as string } }
}

/**
 * REQ-SA-05: Registrar pago de tenant.
 */
export async function registrarPago(
  input: RegistrarPagoInput,
): Promise<MutationResult<{ id: string }>> {
  const actor = await requireSuperAdmin()
  const supabase = createServiceClient()

  const { data, error } = await supabase.rpc('sp_registrar_pago_tenant', {
    p_id_tenant: input.idTenant,
    p_fecha: input.fecha,
    p_monto: input.monto,
    p_medio: input.medio,
    p_nota: input.nota ?? null,
    p_created_by: actor.id,
  })

  if (error) {
    return { ok: false, reason: extraerSlugError(error) }
  }

  return { ok: true, data: { id: data as string } }
}

/**
 * REQ-SA-06: Anular movimiento de cuenta corriente.
 */
export async function anularMovimiento(
  input: AnularMovimientoInput,
): Promise<MutationResult> {
  const actor = await requireSuperAdmin()
  const supabase = createServiceClient()

  const { error } = await supabase.rpc('sp_anular_movimiento_tenant', {
    p_tipo: input.tipo,
    p_id_movimiento: input.idMovimiento,
    p_anulado_por: actor.id,
  })

  if (error) {
    return { ok: false, reason: extraerSlugError(error) }
  }

  return { ok: true }
}
