'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CondicionHabitualFields } from '@/components/inventario/CondicionHabitualFields'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { setCondicionProveedorAction } from '@/lib/cuenta-corriente/actions'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type {
  CondicionHabitual,
  ProveedorCondicionPagoRow,
} from '@/lib/types/cuenta-corriente'

interface Props {
  open: boolean
  onClose: () => void
  idProveedor: string
  condicionActual: ProveedorCondicionPagoRow | null
}

export function CondicionProveedorModal(props: Props) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Condición habitual del proveedor">
      {props.open && <CondicionProveedorForm {...props} />}
    </Modal>
  )
}

function CondicionProveedorForm({
  onClose,
  idProveedor,
  condicionActual,
}: Omit<Props, 'open'>) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [valor, setValor] = useState<CondicionHabitual>({
    condicion: condicionActual?.condicion_pago ?? 'contado',
    plazoDias: condicionActual?.plazo_dias ?? null,
    moneda: condicionActual?.moneda ?? 'ARS',
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await setCondicionProveedorAction({
        idProveedor,
        ...valor,
      })
      if (!res.ok) {
        setError(mensajeDeError(res.reason))
        return
      }
      toast.success('Condición habitual guardada')
      onClose()
      router.refresh()
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormError message={error} />

      <p className="text-xs text-muted">
        Es solo para cargar más rápido: viene elegida en los ingresos nuevos y en cada uno podés
        cambiarla. No modifica las compras ya cargadas.
      </p>

      <CondicionHabitualFields
        idPrefix="cond-prov"
        valor={valor}
        disabled={pending}
        onChange={setValor}
      />

      <div className="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Guardando...' : 'Guardar'}
        </Button>
      </div>
    </form>
  )
}
