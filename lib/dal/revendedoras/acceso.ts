import { createServerClient, createServiceClient } from '../supabase'
import { errorDeRpc } from '../errors'
import type { Session } from '../session'

export async function inviteRevendedora(session: Session, input: {
  idRevendedora: string
  email: string
  nombreCompleto: string
  password: string
}) {
  const admin = createServiceClient()

  // Buscar rol
  const { data: rolData, error: rolError } = await admin
    .from('rol')
    .select('id_rol')
    .eq('id_tenant', session.tenantId)
    .eq('nombre', 'Revendedora')
    .single()
  
  if (rolError || !rolData) {
    return { ok: false as const, reason: 'error-rol-no-encontrado' }
  }

  // Comprobar que la revendedora no tiene acceso
  const { data: revData, error: revError } = await admin
    .from('revendedora')
    .select('id_usuario')
    .eq('id_tenant', session.tenantId)
    .eq('id_revendedora', input.idRevendedora)
    .single()
  
  if (revError || !revData) {
    return { ok: false as const, reason: 'revendedora-not-found' }
  }

  if (revData.id_usuario) {
    return { ok: false as const, reason: 'acceso-duplicado' }
  }

  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { nombre_completo: input.nombreCompleto },
    app_metadata: { tenant_id: session.tenantId, debe_cambiar_clave: true },
  })

  if (authError) {
    if (authError.status === 422) return reactivarAccesoRevendedora(admin, session, input, rolData.id_rol, input.password)
    return { ok: false as const, reason: 'error-invitacion' }
  }
  
  if (!created.user) return { ok: false as const, reason: 'error-invitacion' }

  const authId = created.user.id

  const { error: linkError } = await admin.rpc('sp_enlazar_revendedora_usuario', {
    p_id_revendedora: input.idRevendedora,
    p_id_usuario: authId,
    p_id_tenant: session.tenantId,
    p_email: input.email,
    p_nombre: input.nombreCompleto,
    p_id_rol: rolData.id_rol
  })

  if (linkError) {
    await admin.auth.admin.deleteUser(authId)
    if (linkError.code === '23505') return { ok: false as const, reason: 'email-duplicado' }
    return { ok: false as const, reason: 'error-enlazar' }
  }

  return { ok: true as const, data: { id: authId } }
}

/**
 * El email ya existe en Auth. Si es el de una revendedora a la que se le quitó
 * el acceso (usuario 'inactivo' de este tenant), se reutiliza ese usuario en
 * vez de rechazarlo: revocar no borra el usuario de Auth, así que sin esto no
 * se le podía volver a dar acceso nunca. Cualquier otro caso sigue siendo
 * email duplicado; el SP lo vuelve a comprobar dentro de la transacción.
 */
async function reactivarAccesoRevendedora(
  admin: ReturnType<typeof createServiceClient>,
  session: Session,
  input: { idRevendedora: string; email: string; nombreCompleto: string },
  idRol: string,
  password: string,
) {
  const { data: previo } = await admin
    .from('usuario')
    .select('id_usuario')
    .eq('id_tenant', session.tenantId)
    .in('email', [input.email, input.email.toLowerCase()])
    .eq('estado_usuario', 'inactivo')
    .maybeSingle()

  if (!previo) return { ok: false as const, reason: 'email-duplicado' }

  const { error: authError } = await admin.auth.admin.updateUserById(previo.id_usuario, {
    password,
    user_metadata: { nombre_completo: input.nombreCompleto },
    app_metadata: { debe_cambiar_clave: true },
  })
  if (authError) return { ok: false as const, reason: 'error-invitacion' }

  const { error } = await admin.rpc('sp_reactivar_acceso_revendedora', {
    p_id_revendedora: input.idRevendedora,
    p_id_usuario: previo.id_usuario,
    p_id_tenant: session.tenantId,
    p_nombre: input.nombreCompleto,
    p_id_rol: idRol,
  })
  if (error) {
    const reason = error.message.includes('acceso-duplicado') ? 'acceso-duplicado' : 'email-duplicado'
    return { ok: false as const, reason }
  }

  return { ok: true as const, data: { id: previo.id_usuario } }
}

export async function revocarAccesoRevendedora(input: { idRevendedora: string }) {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc('sp_revocar_acceso_revendedora', {
    p_id_revendedora: input.idRevendedora,
  })

  if (error) {
    if (error.message.includes('revendedora-not-found')) {
      return { ok: false as const, reason: 'revendedora-not-found' }
    }
    if (error.message.includes('sin-acceso')) {
      return { ok: false as const, reason: 'sin-acceso' }
    }
    if (error.message.includes('usuario-not-found')) {
      return { ok: false as const, reason: 'usuario-not-found' }
    }
    if (error.message.includes('no-permission')) {
      return { ok: false as const, reason: 'no-permission' }
    }
    return { ok: false as const, reason: errorDeRpc('sp_revocar_acceso_revendedora', error) }
  }

  return { ok: true as const }
}
