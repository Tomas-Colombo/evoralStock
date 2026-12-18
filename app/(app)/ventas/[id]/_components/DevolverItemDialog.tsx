'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { mensajeDeError } from '@/lib/errores/mensajes'
import {
  MEDIO_PAGO_LABEL,
  type CuentaDestinoRow,
  type MedioPago,
} from '@/lib/types/ventas'
import { devolverItemVentaAction } from '../../actions'

export function DevolverItemDialog({
  idDetalleVenta,
  idVenta,
  cuentas,
  onClose,
}: {
  idDetalleVenta: string | null
  idVenta: string
  cuentas: Array<Pick<CuentaDestinoRow, 'id_cuenta_destino' | 'nombre' | 'tipo'>>
  onClose: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [, start] = useTransition()

  const [reintegroMedio, setReintegroMedio] = useState<MedioPago | ''>('')
  const [reintegroCuenta, setReintegroCuenta] = useState<string>('')

  function devolver() {
    if (!idDetalleVenta) return
    const id = idDetalleVenta
    onClose()
    start(async () => {
      const res = await devolverItemVentaAction({
        idDetalleVenta: id,
        idVenta,
        idCuentaReintegro: reintegroCuenta || undefined,
        medioReintegro: (reintegroMedio as MedioPago) || undefined,
      })
      if (!res.ok) return toast.error('No se pudo devolver', mensajeDeError(res.reason))
      setReintegroMedio('')
      setReintegroCuenta('')
      const reintegro = res.data?.reintegro ?? 0
      if (reintegro > 0) {
        toast.success(`Ítem devuelto. Se generó un reintegro de $${reintegro.toLocaleString('es-AR')}.`)
      } else {
        toast.success('Ítem devuelto sin reintegros.')
      }
      router.refresh()
    })
  }

  return (
    <ConfirmDialog
      open={!!idDetalleVenta}
      title="Devolución del cliente"
      description="El ítem pasa a estado 'devuelto por cliente'. La venta no se anula."
      confirmLabel="Sí, devolver"
      cancelLabel="Cancelar"
      onConfirm={devolver}
      onCancel={() => {
        onClose()
        setReintegroMedio('')
        setReintegroCuenta('')
      }}
    >
      <div className="space-y-4">
        <div className="rounded border border-border p-3 space-y-3 bg-card-2 mt-2">
          <h4 className="font-medium text-sm">Opciones de reintegro (opcional)</h4>
          <p className="text-xs text-muted mb-2">Si corresponde devolver plata, seleccioná por dónde sale.</p>
          <Field htmlFor="reint-medio-dev" label="Medio de pago">
            <Select
              id="reint-medio-dev"
              value={reintegroMedio}
              onChange={(e) => setReintegroMedio(e.target.value as MedioPago | '')}
            >
              <option value="">(Ninguno)</option>
              {(Object.keys(MEDIO_PAGO_LABEL) as MedioPago[])
                .filter((m) => m !== 'cuenta_revendedora')
                .map((m) => (
                  <option key={m} value={m}>{MEDIO_PAGO_LABEL[m]}</option>
                ))}
            </Select>
          </Field>
          {reintegroMedio && (
            <Field htmlFor="reint-cuenta-dev" label="Cuenta origen">
              <Select
                id="reint-cuenta-dev"
                value={reintegroCuenta}
                onChange={(e) => setReintegroCuenta(e.target.value)}
              >
                <option value="">Seleccionar cuenta...</option>
                {cuentas.map((c) => (
                  <option key={c.id_cuenta_destino} value={c.id_cuenta_destino}>
                    {c.nombre}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      </div>
    </ConfirmDialog>
  )
}
