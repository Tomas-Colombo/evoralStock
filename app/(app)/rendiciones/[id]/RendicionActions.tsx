'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DatePicker'
import { Field } from '@/components/ui/Field'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { marcarRendicionPagadaAction } from '../actions'
import { mensajeDeError } from '@/lib/errores/mensajes'

export function RendicionActions({ idRendicion }: { idRendicion: string }) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10))

  function marcar() {
    start(async () => {
      const res = await marcarRendicionPagadaAction({
        idRendicion,
        fechaPago: fecha ? new Date(fecha).toISOString() : null,
      })
      if (!res.ok) return toast.error('No se pudo marcar como pagada', mensajeDeError(res.reason))
      toast.success('Rendición marcada como pagada')
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)} disabled={pending}>
        Marcar pagada
      </Button>
      <Modal
        open={open}
        title="Marcar rendición como pagada"
        onClose={() => setOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
              Cancelar
            </Button>
            <Button onClick={marcar} disabled={pending}>
              {pending ? 'Guardando…' : 'Confirmar'}
            </Button>
          </>
        }
      >
        <Field htmlFor="rp-fecha" label="Fecha de pago" required>
          <DatePicker
            id="rp-fecha"
            required
            value={fecha}
            onChange={(v) => setFecha(v)}
          />
        </Field>
      </Modal>
    </>
  )
}
