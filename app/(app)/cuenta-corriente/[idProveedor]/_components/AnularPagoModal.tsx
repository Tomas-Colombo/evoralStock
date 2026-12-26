'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { useToast } from '@/components/ui/Toast'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { formatearFecha } from '@/lib/fechas'
import type { PagoProveedorRow } from '@/lib/types/cuenta-corriente'
import { formatearMontoMoneda } from '@/lib/utils/moneda'
import { anularPagoProveedorAction } from '../../actions'

export function AnularPagoModal({
  pago,
  onClose,
}: {
  pago: PagoProveedorRow | null
  onClose: () => void
}) {
  return (
    <Modal open={Boolean(pago)} onClose={onClose} title="Anular pago">
      {pago && <AnularPagoForm key={pago.id_pago} pago={pago} onClose={onClose} />}
    </Modal>
  )
}

function AnularPagoForm({
  pago,
  onClose,
}: {
  pago: PagoProveedorRow
  onClose: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [motivo, setMotivo] = useState('')
  const [confirmado, setConfirmado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (!confirmado) {
      setConfirmado(true)
      return
    }
    start(async () => {
      const res = await anularPagoProveedorAction({
        idPago: pago.id_pago,
        motivo: motivo.trim(),
      })
      if (!res.ok) {
        setError(mensajeDeError(res.reason))
        return
      }
      toast.success('Pago anulado')
      onClose()
      router.refresh()
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormError message={error} />
      <p className="text-xs text-muted">
        Vas a anular el pago del {formatearFecha(pago.fecha)} por{' '}
        <strong className="text-text">
          {formatearMontoMoneda(pago.monto_aplicado, pago.moneda_deuda)}
        </strong>
        . El pago queda registrado como anulado y la deuda vuelve al estado
        anterior.
      </p>

      <Field label="Motivo de anulación" htmlFor="anular-pago-motivo">
        <Textarea
          id="anular-pago-motivo"
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value)
            setConfirmado(false)
          }}
          maxLength={200}
          rows={3}
          disabled={pending}
          placeholder="Ej: monto mal cargado"
          required
        />
      </Field>

      {confirmado && (
        <div className="rounded-md border border-alerta-ink bg-alerta-bg p-3 text-xs text-alerta-ink">
          Esta acción no se puede deshacer. Confirmá para anular el pago.
        </div>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button type="submit" variant="danger" disabled={pending}>
          {pending
            ? 'Anulando...'
            : confirmado
              ? 'Confirmar anulación'
              : 'Anular pago'}
        </Button>
      </div>
    </form>
  )
}
