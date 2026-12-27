'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { formaPagoLabel } from '@/lib/types/precios'
import { nombreCliente } from '@/lib/types/clientes'
import type { CuotaFinanciadaRow } from '@/lib/types/cuotas'
import type { VentaConDetalle } from '@/lib/types/ventas'
import { ImprimirTicketButton, type TiendaTicket } from '../../_components/ImprimirTicketButton'

export function VentaResumenCard({
  venta,
  cuotas,
  tienda,
  readonly,
  puedeEditar,
  puedeVerRevendedores,
  tieneComprobante,
  onEditar,
  onEmitirComprobante,
  onAnular,
}: {
  venta: VentaConDetalle
  cuotas: CuotaFinanciadaRow[]
  tienda: TiendaTicket
  readonly: boolean
  puedeEditar: boolean
  puedeVerRevendedores: boolean
  tieneComprobante: boolean
  onEditar: () => void
  onEmitirComprobante: () => void
  onAnular: () => void
}) {
  const total = Number(venta.total)
  const esDeRevendedor = venta.canal === 'revendedora'
  const nombreRevendedor = venta.revendedora
    ? `${venta.revendedora.nombre} ${venta.revendedora.apellido}`.trim()
    : null

  return (
    <Card
      className={`grid grid-cols-2 gap-4 text-sm ${esDeRevendedor ? 'md:grid-cols-5' : 'md:grid-cols-4'}`}
    >
      <div>
        <div className="text-xs uppercase font-mono text-muted">Cliente</div>
        <div className="mt-1">
          {venta.cliente
            ? nombreCliente(venta.cliente)
            : venta.contacto_nombre || 'Consumidor final'}
        </div>
        {(venta.cliente?.telefono || venta.contacto_telefono) && (
          <div className="text-xs text-muted">
            {venta.cliente?.telefono ?? venta.contacto_telefono}
          </div>
        )}
      </div>
      {esDeRevendedor && (
        <div>
          <div className="text-xs uppercase font-mono text-muted">Revendedor</div>
          <div className="mt-1">
            {nombreRevendedor && venta.revendedora ? (
              puedeVerRevendedores ? (
                <Link
                  href={`/revendedores/${venta.revendedora.id_revendedora}`}
                  className="underline decoration-line-2 underline-offset-2 hover:decoration-ink"
                >
                  {nombreRevendedor}
                </Link>
              ) : (
                nombreRevendedor
              )
            ) : (
              <span className="text-muted">Sin acceso al nombre</span>
            )}
          </div>
        </div>
      )}
      <div>
        <div className="text-xs uppercase font-mono text-muted">Forma de pago</div>
        <div className="mt-1">{formaPagoLabel(venta.forma_pago)}</div>
      </div>
      <div>
        <div className="text-xs uppercase font-mono text-muted">Total</div>
        <div className="mt-1 font-mono font-semibold">
          $ {total.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
        </div>
      </div>
      <div
        className={`flex flex-wrap items-end justify-end gap-2 ${esDeRevendedor ? 'col-span-2 md:col-span-1' : ''}`}
      >
        {!readonly && <ImprimirTicketButton venta={venta} cuotas={cuotas} tienda={tienda} />}
        {puedeEditar && (
          <Button size="sm" variant="secondary" onClick={onEditar}>
            Editar
          </Button>
        )}
        {!readonly && !tieneComprobante && (
          <Button size="sm" variant="secondary" onClick={onEmitirComprobante}>
            Emitir comprobante
          </Button>
        )}
        {!readonly && (
          <Button size="sm" variant="danger" onClick={onAnular}>
            Anular venta
          </Button>
        )}
      </div>
    </Card>
  )
}
