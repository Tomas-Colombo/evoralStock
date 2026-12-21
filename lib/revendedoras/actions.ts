'use server'

import { revalidatePath } from 'next/cache'
import { verifySession } from '@/lib/dal/session'
import { classifyAuthError, requireModuleRole } from '@/lib/dal/guard'
import * as dal from '@/lib/dal/revendedoras/acceso'
import { falloDeValidacion } from '@/lib/validation/fallo'
import { z } from 'zod'

export async function darAccesoRevendedoraAction(input: unknown) {
  try {
    const session = await verifySession()
    await requireModuleRole(session, 'revendedoras', 'editar')
    await requireModuleRole(session, 'administracion', 'crear')

    const schema = z.object({
      idRevendedora: z.string().uuid('revendedora-sin-acceso-requerida'),
      email: z.string().email('email-invalido').max(255, 'email-invalido'),
      nombreCompleto: z.string().trim().min(2, 'nombre-corto').max(200, 'nombre-largo'),
      password: z.string().min(8, 'password-corto')
    }).strict()

    const parsed = schema.safeParse(input)
    if (!parsed.success) {
      return falloDeValidacion(parsed.error)
    }

    const res = await dal.inviteRevendedora(session, parsed.data)
    if (res.ok) {
      revalidatePath('/revendedores')
      revalidatePath('/administracion/usuarios')
    }
    return res
  } catch (error) {
    // We already do module guard properly above.
    const auth = classifyAuthError(error)
    if (auth.kind === 'auth') return { ok: false as const, reason: auth.reason }
    return { ok: false as const, reason: 'error-desconocido' }
  }
}
