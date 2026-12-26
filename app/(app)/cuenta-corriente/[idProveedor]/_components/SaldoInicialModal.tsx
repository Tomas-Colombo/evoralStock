'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { NumberInput } from '@/components/ui/NumberInput'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { MONEDAS, MONEDA_LABEL, type Moneda } from '@/lib/types/moneda'
import { registrarSaldoInicialProveedorAction } from '../../actions'

interface Props {
  open: boolean
  onClose: () => void
  idProveedor: string
  fechaHoyIso: string
}

export function SaldoInicialModal(props: Props) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Cargar saldo inicial">
      {props.open && <SaldoInicialForm {...props} />}
    </Modal>
  )
}

function SaldoInicialForm({
  onClose,
  idProveedor,
  fechaHoyIso,
}: Omit<Props, 'open'>) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [moneda, setMoneda] = useState<Moneda>('ARS')
  const [montoStr, setMontoStr] = useState('')
  const [fecha, setFecha] = useState(fechaHoyIso)
  const [fechaVencimiento, setFechaVencimiento] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      const res = await registrarSaldoInicialProveedorAction({
        idProveedor,
        moneda,
        monto: Number(montoStr) || 0,
        fecha,
        fechaVencimiento: fechaVencimiento || null,
      })
      if (!res.ok) {
        setError(mensajeDeError(res.reason))
        return
      }
      toast.success('Saldo inicial registrado')
      onClose()
      router.refresh()
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormError message={error} />

      <div className="rounded-md border border-alerta-ink bg-alerta-bg p-3 text-xs text-alerta-ink">
        Usalo solo para deuda que no está cargada en Utopía. Si la compra ya
        está cargada, cambiá la condición de ese ingreso.
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Moneda" htmlFor="si-moneda">
          <Select
            id="si-moneda"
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

        <Field label="Monto" htmlFor="si-monto">
          <NumberInput
            id="si-monto"
            min="0.01"
            step="0.01"
            value={montoStr}
            onChange={(e) => setMontoStr(e.target.value)}
            disabled={pending}
            required
          />
        </Field>

        <Field label="Fecha" htmlFor="si-fecha">
          <Input
            id="si-fecha"
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            disabled={pending}
            required
          />
        </Field>

        <Field label="Vencimiento (opcional)" htmlFor="si-vencimiento">
          <Input
            id="si-vencimiento"
            type="date"
            value={fechaVencimiento}
            onChange={(e) => setFechaVencimiento(e.target.value)}
            disabled={pending}
          />
        </Field>
      </div>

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
          {pending ? 'Guardando...' : 'Guardar saldo inicial'}
        </Button>
      </div>
    </form>
  )
}
