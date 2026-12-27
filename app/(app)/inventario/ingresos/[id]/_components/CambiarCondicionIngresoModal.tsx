'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { SelectorCondicionPago } from '@/components/inventario/SelectorCondicionPago'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { Modal } from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import { cambiarCondicionIngresoAction } from '@/lib/cuenta-corriente/actions'
import { calcularPlazoInicial } from '@/lib/cuenta-corriente/dominio/condicion-pago'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type { CondicionPago } from '@/lib/types/cuenta-corriente'

interface Props {
  open: boolean
  onClose: () => void
  idIngreso: string
  condicionActual: CondicionPago
  fechaPrimeraParteIso: string
  fechaVencimientoActual: string | null
  tienePartes?: boolean
}

export function CambiarCondicionIngresoModal(props: Props) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Cambiar condición de pago">
      {props.open && <CambiarCondicionIngresoForm {...props} />}
    </Modal>
  )
}

function CambiarCondicionIngresoForm({
  onClose,
  idIngreso,
  condicionActual,
  fechaPrimeraParteIso,
  fechaVencimientoActual,
  tienePartes = false,
}: Omit<Props, 'open'>) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const plazoInicial = calcularPlazoInicial(
    condicionActual,
    fechaPrimeraParteIso,
    fechaVencimientoActual,
  )
  const [condicion, setCondicion] = useState<CondicionPago>(condicionActual)
  const [plazoDias, setPlazoDias] = useState<number | null>(plazoInicial)

  const sinCambios =
    condicion === condicionActual && plazoDias === plazoInicial

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (sinCambios) return
    setError(null)
    start(async () => {
      const res = await cambiarCondicionIngresoAction({
        idIngreso,
        condicion,
        plazoDias,
      })
      if (!res.ok) {
        setError(mensajeDeError(res.reason))
        return
      }
      toast.success('Condición de pago actualizada')
      onClose()
      router.refresh()
    })
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <FormError message={error} />

      <div className="rounded-md border border-alerta-ink bg-alerta-bg p-3 text-xs text-alerta-ink">
        {tienePartes
          ? 'Este cambio aplica a todas las partes de la factura y modifica los movimientos de dinero del mes de la compra.'
          : 'Este cambio aplica a todas las partes de la factura (si tuviera) y modifica los movimientos de dinero del mes de la compra.'}
      </div>

      <SelectorCondicionPago
        condicion={condicion}
        plazoDias={plazoDias}
        fechaIngresoIso={fechaPrimeraParteIso}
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
        <Button type="submit" disabled={pending || sinCambios}>
          {pending ? 'Guardando...' : 'Guardar'}
        </Button>
      </div>
    </form>
  )
}
