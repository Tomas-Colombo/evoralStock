import { createServerClient } from '../supabase'
import { errorDeRpc } from '../errors'
import type { Session } from '../session'
import { requireModuleRole } from '../guard'
import type { RevendedoraPayload } from '../../validation/revendedoras'
import type { RevendedoraRow } from '../../types/revendedoras'
import { nombreComisionFija } from '@/lib/revendedoras/dominio/comision'

export async function listarRevendedoras(session: Session) {
  await requireModuleRole(session, 'revendedoras', 'ver')
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('revendedora')
    .select('*')
    .order('nombre', { ascending: true })

  if (error) throw error
  return data as RevendedoraRow[]
}

export async function obtenerRevendedora(session: Session, id: string) {
  await requireModuleRole(session, 'revendedoras', 'ver')
  const supabase = await createServerClient()
  const { data, error } = await supabase
    .from('revendedora')
    .select('*')
    .eq('id_revendedora', id)
    .single()

  if (error) {
    if (error.code === 'PGRST116') return null
    throw error
  }
  return data as RevendedoraRow
}

export async function crearRevendedora(payload: RevendedoraPayload) {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_crear_revendedora', {
    p_nombre: payload.nombre,
    p_apellido: payload.apellido,
    p_telefono: payload.telefono || null,
    p_email: payload.email || null,
    p_notas: payload.notas || null,
  })

  if (error) {
    if (error.code === '23505') return { ok: false as const, reason: 'email-duplicado' }
    if (error.code === 'P0002') return { ok: false as const, reason: 'revendedora-not-found' }
    if (error.message.includes('modulo-revendedoras-deshabilitado')) return { ok: false as const, reason: 'modulo-revendedoras-deshabilitado' }
    if (error.message.includes('no-permission')) return { ok: false as const, reason: 'no-permission' }
    throw error
  }

  return { ok: true as const, data }
}

export async function editarRevendedora(id: string, payload: RevendedoraPayload) {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_editar_revendedora', {
    p_id: id,
    p_nombre: payload.nombre,
    p_apellido: payload.apellido,
    p_telefono: payload.telefono || null,
    p_email: payload.email || null,
    p_notas: payload.notas || null,
  })

  if (error) {
    if (error.code === '23505') return { ok: false as const, reason: 'email-duplicado' }
    if (error.code === 'P0002' || error.message.includes('revendedora-not-found')) return { ok: false as const, reason: 'revendedora-not-found' }
    if (error.message.includes('modulo-revendedoras-deshabilitado')) return { ok: false as const, reason: 'modulo-revendedoras-deshabilitado' }
    if (error.message.includes('no-permission')) return { ok: false as const, reason: 'no-permission' }
    throw error
  }

  return { ok: true as const }
}

export async function bajaRevendedora(id: string) {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_baja_revendedora', {
    p_id: id,
  })

  if (error) {
    if (error.code === 'P0002' || error.message.includes('revendedora-not-found')) return { ok: false as const, reason: 'revendedora-not-found' }
    if (error.message.includes('modulo-revendedoras-deshabilitado')) return { ok: false as const, reason: 'modulo-revendedoras-deshabilitado' }
    if (error.message.includes('no-permission')) return { ok: false as const, reason: 'no-permission' }
    throw error
  }

  return { ok: true as const }
}

export async function spCrearRevendedoraConComision(input: {
  nombre: string
  apellido: string
  telefono?: string
  email?: string
  notas?: string
  comisionPropia?: number
  ip?: string | null
}): Promise<{ ok: true; data: string } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('sp_crear_revendedora_con_comision', {
    p_nombre: input.nombre,
    p_apellido: input.apellido,
    p_telefono: input.telefono || null,
    p_email: input.email || null,
    p_notas: input.notas || null,
    p_porcentaje_fijo: input.comisionPropia ?? null,
    p_nombre_regla:
      input.comisionPropia !== undefined ? nombreComisionFija(input.comisionPropia) : null,
    p_ip: input.ip ?? null,
  })

  if (error) {
    if (error.code === '23505' || error.message.includes('email-duplicado')) {
      return { ok: false, reason: 'email-duplicado' }
    }
    if (error.message.includes('modulo-revendedoras-deshabilitado')) {
      return { ok: false, reason: 'modulo-revendedoras-deshabilitado' }
    }
    if (error.message.includes('no-permission')) {
      return { ok: false, reason: 'no-permission' }
    }
    if (error.code === '23P01' || error.message.includes('regla-solapada')) {
      return { ok: false, reason: 'regla-solapada' }
    }
    return { ok: false, reason: errorDeRpc('sp_crear_revendedora_con_comision', error) }
  }

  return { ok: true, data: data as string }
}

export async function spDescartarAltaRevendedora(
  id: string,
  ip?: string | null,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_descartar_alta_revendedora', {
    p_id: id,
    p_ip: ip ?? null,
  })

  if (error) {
    if (error.message.includes('no-permission')) return { ok: false, reason: 'no-permission' }
    if (error.message.includes('modulo-revendedoras-deshabilitado')) {
      return { ok: false, reason: 'modulo-revendedoras-deshabilitado' }
    }
    if (error.code === 'P0002' || error.message.includes('revendedora-not-found')) {
      return { ok: false, reason: 'revendedora-not-found' }
    }
    if (error.message.includes('acceso-duplicado')) return { ok: false, reason: 'acceso-duplicado' }
    if (error.code === '23503' || error.message.includes('revendedora-con-movimientos')) {
      return { ok: false, reason: 'revendedora-con-movimientos' }
    }
    return { ok: false, reason: errorDeRpc('sp_descartar_alta_revendedora', error) }
  }

  return { ok: true }
}


