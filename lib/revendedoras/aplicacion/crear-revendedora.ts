import 'server-only'

import type { Session } from '@/lib/dal/session'
import { crearRevendedora, bajaRevendedora } from '@/lib/dal/revendedoras/revendedora'
import { inviteRevendedora } from '@/lib/dal/revendedoras/acceso'
import { guardarComisionPropia } from '@/lib/dal/revendedoras/comisiones'
import { hoyISO } from '@/lib/utils/hoy'

/**
 * Alta unificada de revendedora: crea el registro, opcionalmente genera su
 * acceso al portal (con baja si el invite falla) y opcionalmente fija su
 * comisión propia.
 */
export async function crearRevendedoraConAccesoYComision(input: {
  session: Session
  nombre: string
  apellido: string
  telefono?: string
  email?: string
  notas?: string
  crearAcceso?: boolean
  passwordAcceso?: string
  comisionPropia?: number
}): Promise<{ ok: true; data: string } | { ok: false; reason: string }> {
  const res = await crearRevendedora({
    nombre: input.nombre,
    apellido: input.apellido,
    telefono: input.telefono,
    email: input.email,
    notas: input.notas,
  })

  if (!res.ok) {
    return res
  }

  const idRevendedora = res.data

  if (input.crearAcceso && input.email && input.passwordAcceso) {
    const inviteRes = await inviteRevendedora(input.session, {
      idRevendedora,
      email: input.email,
      nombreCompleto: `${input.nombre} ${input.apellido}`,
      password: input.passwordAcceso,
    })
    if (!inviteRes.ok) {
      await bajaRevendedora(idRevendedora).catch(() => {})
      return inviteRes
    }
  }

  if (input.comisionPropia !== undefined) {
    const comRes = await guardarComisionPropia({
      id_revendedora: idRevendedora,
      tipo: 'fijo',
      porcentajeFijo: input.comisionPropia,
      vigente_desde: hoyISO(),
    })
    if (!comRes.ok) {
      return comRes
    }
  }

  return { ok: true, data: idRevendedora }
}
