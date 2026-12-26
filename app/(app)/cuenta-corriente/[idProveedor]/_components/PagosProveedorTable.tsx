'use client'

import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, TBody, Td, Th, THead, Tr, TableFrame } from '@/components/ui/TableParts'
import { formatearFecha } from '@/lib/fechas'
import {
  MEDIO_PAGO_PROVEEDOR_LABEL,
  type PagoProveedorRow,
} from '@/lib/types/cuenta-corriente'
import { formatearMontoMoneda } from '@/lib/utils/moneda'

export function PagosProveedorTable({
  pagos,
  destinosPagos,
  totalPagos,
  paginaPagos,
  pageSizePagos,
  puedePagar,
  onAnular,
}: {
  pagos: PagoProveedorRow[]
  destinosPagos: Record<string, string>
  totalPagos: number
  paginaPagos: number
  pageSizePagos: number
  puedePagar: boolean
  onAnular: (pago: PagoProveedorRow) => void
}) {
  return (
    <Card className="space-y-4">
      <h2 className="text-sm font-semibold text-text">Pagos</h2>
      {pagos.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">
          {paginaPagos > 1
            ? 'No hay pagos en esta página.'
            : 'Todavía no hay pagos registrados para este proveedor.'}
        </p>
      ) : (
        <TableFrame>
          <DataTable>
            <THead>
              <Tr>
                <Th>Fecha</Th>
                <Th>Entrega</Th>
                <Th align="right">Aplicado</Th>
                <Th align="right">Equiv. ARS</Th>
                <Th>Medio</Th>
                <Th>Destino</Th>
                <Th>Estado</Th>
                <Th align="right">Acciones</Th>
              </Tr>
            </THead>
            <TBody>
              {pagos.map((p) => (
                <Tr
                  key={p.id_pago}
                  className={p.anulado ? 'opacity-60' : undefined}
                >
                  <Td className="tabular-nums">{formatearFecha(p.fecha)}</Td>
                  <Td className="tabular-nums">
                    {formatearMontoMoneda(p.monto_entrega, p.moneda_entrega)}
                    {p.cotizacion != null && (
                      <span className="block text-[11px] text-muted">
                        Cotiz. {p.cotizacion}
                      </span>
                    )}
                  </Td>
                  <Td className="text-right font-medium tabular-nums">
                    {formatearMontoMoneda(p.monto_aplicado, p.moneda_deuda)}
                  </Td>
                  <Td className="text-right tabular-nums">
                    {formatearMontoMoneda(p.monto_ars, 'ARS')}
                  </Td>
                  <Td>
                    <div>
                      {MEDIO_PAGO_PROVEEDOR_LABEL[p.medio_pago] ?? p.medio_pago}
                    </div>
                    {p.referencia && (
                      <div className="text-[11px] text-muted">
                        Ref: {p.referencia}
                      </div>
                    )}
                  </Td>
                  <Td className="text-xs text-muted">
                    {destinosPagos[p.id_pago] ?? 'A cuenta'}
                  </Td>
                  <Td>
                    {p.anulado ? (
                      <div>
                        <Badge variant="danger">Anulado</Badge>
                        {p.motivo_anulacion && (
                          <p className="mt-1 text-[11px] text-muted">
                            {p.motivo_anulacion}
                          </p>
                        )}
                      </div>
                    ) : (
                      <Badge variant="success">Vigente</Badge>
                    )}
                  </Td>
                  <Td className="text-right">
                    {puedePagar && !p.anulado && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onAnular(p)}
                      >
                        Anular
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </DataTable>
        </TableFrame>
      )}

      <PaginacionUrl
        page={paginaPagos}
        pageSize={pageSizePagos}
        total={totalPagos}
        param="paginaPagos"
      />
    </Card>
  )
}
