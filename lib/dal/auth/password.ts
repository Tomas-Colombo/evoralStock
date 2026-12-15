import { createServerClient } from '@/lib/dal/supabase'

export type CambiarPasswordReason =
  | 'password-actual-incorrecta'
  | 'error-actualizar-password'

/**
 * Re-verifica la contraseña actual con `signInWithPassword` antes de llamar a
 * `updateUser` (REQ-AUTH-05/06). La auditoría en `sp_change_password_user` es
 * best-effort: ni un `{ error }` retornado por `rpc()` ni una excepción deben
 * revertir ni reportar como fallido un cambio de contraseña ya aplicado.
 */
export async function cambiarPasswordUsuario(input: {
  idUsuario: string
  email: string
  passwordActual: string
  passwordNuevo: string
}): Promise<{ ok: true } | { ok: false; reason: CambiarPasswordReason }> {
  const supabase = await createServerClient()

  const { error: reverifyError } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.passwordActual,
  })

  if (reverifyError) {
    return { ok: false, reason: 'password-actual-incorrecta' }
  }

  const { error: updateError } = await supabase.auth.updateUser({
    password: input.passwordNuevo,
  })

  if (updateError) {
    return { ok: false, reason: 'error-actualizar-password' }
  }

  try {
    const { error: auditError } = await supabase.rpc('sp_change_password_user', {
      p_id_usuario: input.idUsuario,
    })
    if (auditError) {
      console.error('[auth] error en auditoría de cambio de contraseña:', auditError.message)
    }
  } catch (err) {
    console.error(
      '[auth] excepción en auditoría de cambio de contraseña:',
      err instanceof Error ? err.message : String(err),
    )
  }

  return { ok: true }
}
