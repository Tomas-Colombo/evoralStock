'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { useConfirm, type ConfirmOptions } from '@/components/ui/useConfirm'
import { mensajeDeError } from '@/lib/errores/mensajes'

type Resultado = { ok: true } | { ok: false; reason: string }

export interface BajaReactivarButtonProps {
  activo: boolean
  /** Recibe el estado NUEVO (`!activo`). Llama a la Server Action de la entidad. */
  onCambiar: (activo: boolean) => Promise<Resultado>
  /** Advertencia antes de dar de baja: qué deja de pasar con la entidad. */
  confirmarBaja: Pick<ConfirmOptions, 'title' | 'description'>
  /** Sin esto, reactivar no pide confirmación: no saca nada de circulación. */
  confirmarReactivar?: Pick<ConfirmOptions, 'title' | 'description'>
  toastBaja: string
  toastReactivar: string
}

/**
 * Botón "Dar de baja" / "Reactivar" para cualquier entidad con `activo`.
 * Proveedores y productos tenían cada uno su versión (uno con confirm inline,
 * el otro un checkbox perdido en el form de edición); este es el único.
 */
export function BajaReactivarButton({
  activo,
  onCambiar,
  confirmarBaja,
  confirmarReactivar,
  toastBaja,
  toastReactivar,
}: BajaReactivarButtonProps) {
  const router = useRouter()
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const [pending, start] = useTransition()

  async function handleClick() {
    if (activo) {
      const ok = await confirm({ ...confirmarBaja, confirmLabel: 'Sí, dar de baja', variant: 'danger' })
      if (!ok) return
    } else if (confirmarReactivar) {
      const ok = await confirm({ ...confirmarReactivar, confirmLabel: 'Sí, reactivar' })
      if (!ok) return
    }

    start(async () => {
      const res = await onCambiar(!activo)
      if (!res.ok) {
        toast.error('No se pudo actualizar', mensajeDeError(res.reason))
        return
      }
      toast.success(activo ? toastBaja : toastReactivar)
      router.refresh()
    })
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={handleClick} disabled={pending}>
        {pending ? 'Guardando…' : activo ? 'Dar de baja' : 'Reactivar'}
      </Button>
      {confirmDialog}
    </>
  )
}
