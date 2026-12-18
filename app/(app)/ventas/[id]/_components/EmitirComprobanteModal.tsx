'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import { TIPO_COMPROBANTE_LABEL, type TipoComprobante } from '@/lib/types/ventas'
import { emitirComprobanteAction } from '../../actions'

export function EmitirComprobanteModal({
  open,
  idVenta,
  onClose,
}: {
  open: boolean
  idVenta: string
  onClose: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [tipoComp, setTipoComp] = useState<TipoComprobante>('ticket')
  const [numeroComp, setNumeroComp] = useState('')
  const erroresComp = useErroresDeFormulario()

  function emitir(e: React.FormEvent) {
    e.preventDefault()
    erroresComp.limpiarErrores()
    if (!numeroComp.trim()) return erroresComp.fijarErrorGeneral('payload-invalido')
    start(async () => {
      const res = await emitirComprobanteAction({
        idVenta,
        tipo: tipoComp,
        numero: numeroComp,
      })
      if (!res.ok) return erroresComp.aplicarFallo(res)
      toast.success('Comprobante emitido')
      onClose()
      setNumeroComp('')
      router.refresh()
    })
  }

  return (
    <Modal
      open={open}
      title="Emitir comprobante"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={(e: React.MouseEvent) => emitir(e as unknown as React.FormEvent)} disabled={pending}>
            {pending ? 'Emitiendo…' : 'Emitir'}
          </Button>
        </>
      }
    >
      <form onSubmit={emitir} className="space-y-3">
        <Field htmlFor="c-tipo" label="Tipo" required>
          <Select
            id="c-tipo"
            value={tipoComp}
            onChange={(e) => setTipoComp(e.target.value as TipoComprobante)}
          >
            {(Object.keys(TIPO_COMPROBANTE_LABEL) as TipoComprobante[]).map((t) => (
              <option key={t} value={t}>{TIPO_COMPROBANTE_LABEL[t]}</option>
            ))}
          </Select>
        </Field>
        <Field htmlFor="c-num" label="Número" required>
          <Input
            id="c-num"
            value={numeroComp}
            onChange={(e) => setNumeroComp(e.target.value)}
            autoFocus
          />
        </Field>
        <FormError message={erroresComp.errorGeneral} />
      </form>
    </Modal>
  )
}
