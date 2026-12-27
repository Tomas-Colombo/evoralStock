'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Checkbox } from '@/components/ui/Checkbox'
import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/Select'
import { useToast } from '@/components/ui/Toast'
import { mensajeDeError } from '@/lib/errores/mensajes'
import {
  MEDIO_PAGO_LABEL,
  type CuentaDestinoRow,
  type MedioPago,
} from '@/lib/types/cobros'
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
  const [fallada, setFallada] = useState(false)

  function devolver() {
    if (!idDetalleVenta) return
    const id = idDetalleVenta
    const marcadaFallada = fallada
    onClose()
    setFallada(false)
    start(async () => {
      const res = await devolverItemVentaAction({
        idDetalleVenta: id,
        idVenta,
        idCuentaReintegro: reintegroCuenta || undefined,
        medioReintegro: (reintegroMedio as MedioPago) || undefined,
        fallada: marcadaFallada,
      })
      if (!res.ok) return toast.error('No se pudo devolver', mensajeDeError(res.reason))
      setReintegroMedio('')
      setReintegroCuenta('')
      const reintegro = res.data?.reintegro ?? 0
      const enRevision = res.data?.estado_item
        ? res.data.estado_item === 'devuelto_cliente'
        : marcadaFallada
      const donde = enRevision
        ? 'La prenda quedó en revisión hasta reponerla o darla de baja desde su ficha.'
        : 'La prenda volvió a estar disponible para vender.'
      if (reintegro > 0) {
        toast.success(`Devolución registrada. Se generó un reintegro de $${reintegro.toLocaleString('es-AR')}. ${donde}`)
      } else {
        toast.success(`Devolución registrada sin reintegros. ${donde}`)
      }
      router.refresh()
    })
  }

  return (
    <ConfirmDialog
      open={!!idDetalleVenta}
      title="Devolución del cliente"
      description={
        fallada
          ? 'La venta no se anula y la prenda queda en revisión hasta reponerla o darla de baja desde su ficha.'
          : 'La venta no se anula y la prenda vuelve a estar disponible para vender.'
      }
      confirmLabel="Sí, devolver"
      cancelLabel="Cancelar"
      onConfirm={devolver}
      onCancel={() => {
        onClose()
        setReintegroMedio('')
        setReintegroCuenta('')
        setFallada(false)
      }}
    >
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <Checkbox
            checked={fallada}
            onChange={(e) => setFallada(e.target.checked)}
          />
          <span>Está fallada, dejar para revisar</span>
        </label>
        <div className="rounded border border-border p-3 space-y-3 bg-card-2 mt-2">
          <h4 className="font-medium text-sm">Opciones de reintegro (opcional)</h4>
          <p className="text-xs text-muted mb-2">Si corresponde devolver dinero, seleccioná por dónde sale.</p>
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
