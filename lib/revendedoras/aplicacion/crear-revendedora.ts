import 'server-only'

import type { Session } from '@/lib/dal/session'
import {
  spCrearRevendedoraConComision,
  spDescartarAltaRevendedora,
} from '@/lib/dal/revendedoras/revendedora'
import { inviteRevendedora } from '@/lib/dal/revendedoras/acceso'

async function descartarSilencioso(idRevendedora: string, ip?: string | null): Promise<void> {
  try {
    const res = await spDescartarAltaRevendedora(idRevendedora, ip)
    if (!res.ok) {
      console.error('[crearRevendedora] fallo al descartar alta:', res.reason)
    }
  } catch (err) {
    console.error('[crearRevendedora] excepción al descartar alta:', err)
  }
}

/**
 * Alta unificada de revendedora: crea registro + comisión propia en una única
 * transacción (`sp_crear_revendedora_con_comision`), y opcionalmente genera su
 * acceso al portal. Si la invitación falla o lanza excepción, descarta el alta
 * recién creada con `sp_descartar_alta_revendedora`.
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
  ip?: string | null
}): Promise<{ ok: true; data: string } | { ok: false; reason: string }> {
  const res = await spCrearRevendedoraConComision({
    nombre: input.nombre,
    apellido: input.apellido,
    telefono: input.telefono,
    email: input.email,
    notas: input.notas,
    comisionPropia: input.comisionPropia,
    ip: input.ip,
  })

  if (!res.ok) {
    return res
  }

  const idRevendedora = res.data

  if (input.crearAcceso && input.email && input.passwordAcceso) {
    let inviteRes: Awaited<ReturnType<typeof inviteRevendedora>>
    try {
      inviteRes = await inviteRevendedora(input.session, {
        idRevendedora,
        email: input.email,
        nombreCompleto: `${input.nombre} ${input.apellido}`,
        password: input.passwordAcceso,
      })
    } catch (err) {
      await descartarSilencioso(idRevendedora, input.ip)
      throw err
    }
    if (!inviteRes.ok) {
      await descartarSilencioso(idRevendedora, input.ip)
      return inviteRes
    }
  }

  return { ok: true, data: idRevendedora }
}
