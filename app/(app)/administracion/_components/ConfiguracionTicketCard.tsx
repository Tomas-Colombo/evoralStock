'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { mensajeDeError } from '@/lib/errores/mensajes'
import {
  ANCHOS_TICKET_MM,
  resolverAnchoTicket,
  type AnchoTicketMm,
} from '@/lib/configuracion/dominio/ancho-ticket'
import { setAnchoTicketAction } from '../actions'

export function ConfiguracionTicketCard({
  inicial,
  canEdit,
}: {
  inicial: AnchoTicketMm
  canEdit: boolean
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [ancho, setAncho] = useState<AnchoTicketMm>(inicial)

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!canEdit) return
    start(async () => {
      const res = await setAnchoTicketAction({ anchoMm: ancho })
      if (!res.ok) return toast.error('No se pudo guardar', mensajeDeError(res.reason))
      toast.success('Configuración guardada', `Los tickets salen en rollo de ${ancho} mm.`)
      router.refresh()
    })
  }

  return (
    <Card as="section" className="space-y-4">
      <div>
        <h3 className="font-display text-lg">Ticket de venta</h3>
        <p className="mt-0.5 text-sm text-muted">
          Elegí el ancho del rollo de tu ticketera. Lo usa el botón «Imprimir ticket» de cada venta,
          con el logo del negocio.
        </p>
      </div>

      <form onSubmit={submit} className="space-y-4">
        <div className="max-w-xs">
          <Field htmlFor="cfg-ticket-ancho" label="Ancho del rollo">
            <Select
              id="cfg-ticket-ancho"
              value={ancho}
              onChange={(e) => setAncho(resolverAnchoTicket(Number(e.target.value)))}
              disabled={!canEdit || pending}
            >
              {ANCHOS_TICKET_MM.map((a) => (
                <option key={a} value={a}>{a} mm</option>
              ))}
            </Select>
          </Field>
        </div>
        {canEdit && (
          <Button type="submit" size="sm" disabled={pending || ancho === inicial}>
            {pending ? 'Guardando…' : 'Guardar ancho'}
          </Button>
        )}
      </form>
    </Card>
  )
}
