'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Modal } from '@/components/ui/Modal'
import { Textarea } from '@/components/ui/Textarea'
import { useErroresDeFormulario } from '@/components/ui/useErroresDeFormulario'
import { useToast } from '@/components/ui/Toast'
import { nombreCliente } from '@/lib/types/clientes'
import type { VentaConDetalle } from '@/lib/types/ventas'
import { SelectorCliente, type ClienteOption } from '../../_components/SelectorCliente'
import { corregirVentaAction } from '../../actions'

/**
 * Corrige lo que no mueve plata ni stock: el cliente y la nota. Se monta al
 * abrir y se desmonta al cerrar, así siempre arranca con los datos guardados.
 */
export function EditarVentaModal({
  venta,
  clientes,
  tieneCuotas,
  onClose,
}: {
  venta: VentaConDetalle
  clientes: ClienteOption[]
  tieneCuotas: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const [idCliente, setIdCliente] = useState(venta.id_cliente ?? '')
  const [nota, setNota] = useState(venta.observaciones ?? '')
  const errores = useErroresDeFormulario()

  // Mismas reglas que sp_corregir_venta, para avisar antes de guardar.
  const tieneComprobante = venta.comprobantes.length > 0
  const faltaCliente = tieneCuotas && !idCliente
  const cambiaDeudor = tieneCuotas && !!idCliente && idCliente !== venta.id_cliente

  function guardar() {
    errores.limpiarErrores()
    start(async () => {
      const res = await corregirVentaAction({
        idVenta: venta.id_venta,
        idCliente: idCliente || null,
        observaciones: nota.trim() || null,
      })
      if (!res.ok) return errores.aplicarFallo(res)
      toast.success('Venta actualizada')
      onClose()
      router.refresh()
    })
  }

  return (
    <Modal
      open
      title="Editar venta"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button onClick={guardar} disabled={pending || faltaCliente}>
            {pending ? 'Guardando…' : 'Guardar'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {tieneComprobante ? (
          <div className="text-sm">
            <div className="text-[13px] font-semibold text-text">Cliente</div>
            <div className="mt-1">{nombreCliente(venta.cliente)}</div>
            <p className="mt-1 text-xs text-muted">
              No se puede cambiar porque la venta ya tiene un comprobante emitido.
            </p>
          </div>
        ) : (
          <SelectorCliente
            id="ev-cliente"
            clientes={clientes}
            idCliente={idCliente}
            nombre={venta.cliente ? nombreCliente(venta.cliente) : ''}
            onChange={setIdCliente}
            required={tieneCuotas}
            error={faltaCliente ? 'La venta tiene cuotas: elegí quién las debe.' : undefined}
            disabled={pending}
          />
        )}
        {cambiaDeudor && (
          <p className="text-xs text-muted">
            Las cuotas de esta venta pasan a nombre del cliente nuevo.
          </p>
        )}
        <Field htmlFor="ev-nota" label="Nota">
          <Textarea
            id="ev-nota"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            maxLength={1000}
            rows={3}
            disabled={pending}
          />
        </Field>
        <p className="text-xs text-muted">
          El total, la fecha y el cobro no se editan. Para cambiar una prenda usá «Cambiar» en la
          línea.
        </p>
        <FormError message={errores.errorGeneral} />
      </div>
    </Modal>
  )
}
