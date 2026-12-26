'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { SelectorCondicionPago } from '@/components/inventario/SelectorCondicionPago'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { setCondicionProveedorAction } from '@/lib/cuenta-corriente/actions'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type {
  CondicionPago,
  ProveedorCondicionPagoRow,
} from '@/lib/types/cuenta-corriente'
import { MONEDAS, MONEDA_LABEL, type Moneda } from '@/lib/types/moneda'

interface Props {
  open: boolean
  onClose: () => void
  idProveedor: string
  condicionActual: ProveedorCondicionPagoRow | null
  fechaHoyIso: string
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
  fechaHoyIso,
}: Omit<Props, 'open'>) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [condicion, setCondicion] = useState<CondicionPago>(
    condicionActual?.condicion_pago ?? 'contado',
  )
  const [plazoDias, setPlazoDias] = useState<number | null>(
    condicionActual?.plazo_dias ?? null,
  )
  const [moneda, setMoneda] = useState<Moneda>(condicionActual?.moneda ?? 'ARS')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await setCondicionProveedorAction({
        idProveedor,
        condicion,
        plazoDias,
        moneda,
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
        Se aplica a los ingresos nuevos. No modifica las compras ya cargadas.
      </p>

      <Field label="Moneda habitual" htmlFor="cond-prov-moneda">
        <Select
          id="cond-prov-moneda"
          value={moneda}
          onChange={(e) => setMoneda(e.target.value as Moneda)}
          disabled={pending}
        >
          {MONEDAS.map((m) => (
            <option key={m} value={m}>
              {MONEDA_LABEL[m]}
            </option>
          ))}
        </Select>
      </Field>

      <SelectorCondicionPago
        condicion={condicion}
        plazoDias={plazoDias}
        fechaIngresoIso={fechaHoyIso}
        puedeEditar={true}
        disabled={pending}
        onChange={(next) => {
          setCondicion(next.condicion)
          setPlazoDias(next.plazoDias)
        }}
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
