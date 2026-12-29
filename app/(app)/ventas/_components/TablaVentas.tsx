import Link from 'next/link'
import { StatusDot } from '@/components/ui/StatusMark'
import { DataTable, TBody, Td, Th, THead, Tr } from '@/components/ui/TableParts'
import type { VentaListada } from '@/lib/dal/ventas/venta'
import { nombreCliente } from '@/lib/types/clientes'
import { formatearFechaHora } from '@/lib/fechas'

/**
 * Tabla compartida del módulo Ventas: usada tanto por el listado del período
 * como por la tarjeta de búsqueda puntual (por N°/cliente o por producto/QR).
 */
export function TablaVentas({
  ventas,
  mostrarCanal,
  from,
}: {
  ventas: VentaListada[]
  mostrarCanal: boolean
  /** La vista actual con sus filtros, para volver desde la venta. */
  from: string
}) {
  return (
    <div className="overflow-x-auto">
      <DataTable>
        <THead>
          <Th>N°</Th>
          <Th>Fecha</Th>
          {mostrarCanal && <Th>Canal</Th>}
          <Th>Cliente</Th>
          <Th>Forma pago</Th>
          <Th align="right">Total</Th>
          <Th>Estado</Th>
          <Th align="right">
            <span className="sr-only">Acciones</span>
          </Th>
        </THead>
        <TBody>
          {ventas.map((v) => (
            <Tr key={v.id_venta}>
              <Td className="font-mono whitespace-nowrap">{v.numero}</Td>
              <Td>{formatearFechaHora(v.fecha)}</Td>
              {mostrarCanal && (
                <Td>
                  <span
                    className={`text-xs font-mono uppercase ${
                      v.canal === 'revendedora' ? 'text-ink' : 'text-petrol'
                    }`}
                  >
                    {v.canal === 'revendedora' ? 'Revendedor' : 'Local'}
                  </span>
                </Td>
              )}
              <Td>{nombreCliente(v.cliente)}</Td>
              <Td className="capitalize">{v.forma_pago.replace('_', ' ')}</Td>
              <Td align="right" className="font-mono">
                $ {Number(v.total).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
              </Td>
              <Td>
                {/* La fila no trae estado de cobro: sólo registrada o
                    anulada. Punto en tinta / punto de alerta, siempre
                    con la palabra al lado. */}
                {v.estado_venta === 'anulada' ? (
                  <StatusDot tone="alerta">Anulada</StatusDot>
                ) : (
                  <StatusDot tone="ok">Registrada</StatusDot>
                )}
              </Td>
              <Td align="right">
                <Link
                  href={`/ventas/${v.id_venta}?from=${encodeURIComponent(from)}`}
                  className="-mx-2 rounded-[4px] px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
                >
                  Ver
                </Link>
              </Td>
            </Tr>
          ))}
        </TBody>
      </DataTable>
    </div>
  )
}
