'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DatePicker'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Modal } from '@/components/ui/Modal'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import { hoyISO, instanteDeDia } from '@/lib/utils/hoy'
import { marcarRendicionPagadaAction } from '../../actions'

export function RendicionActions({ idRendicion }: { idRendicion: string }) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [fecha, setFecha] = useState(() => hoyISO())
  const { errorGeneral, limpiarErrores, aplicarFallo } = useErroresDeFormulario()

  function marcar() {
    limpiarErrores()
    start(async () => {
      const res = await marcarRendicionPagadaAction({
        idRendicion,
        fechaPago: fecha ? instanteDeDia(fecha) : null,
      })
      if (!res.ok) return aplicarFallo(res)
      toast.success('Rendición marcada como pagada')
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <>
      <Button
        size="sm"
        onClick={() => {
          limpiarErrores()
          setOpen(true)
        }}
        disabled={pending}
      >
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
        <div className="space-y-4">
          <Field htmlFor="rp-fecha" label="Fecha de pago" required>
            <DatePicker
              id="rp-fecha"
              required
              value={fecha}
              onChange={(v) => setFecha(v)}
            />
          </Field>
          <FormError message={errorGeneral} />
        </div>
      </Modal>
    </>
  )
}
