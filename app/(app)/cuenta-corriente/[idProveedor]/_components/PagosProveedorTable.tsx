'use client'

import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { anchoMontos, MontoColumna } from '@/components/ui/MontoColumna'
import { DataTable, TBody, Td, Th, THead, Tr } from '@/components/ui/TableParts'
import {
  ESTADOS_PAGO,
  type FiltrosCuentaProveedor,
} from '@/lib/cuenta-corriente/dominio/filtros-cuenta'
import { formatearFecha } from '@/lib/fechas'
import {
  MEDIOS_PAGO_PROVEEDOR,
  MEDIO_PAGO_PROVEEDOR_LABEL,
  type PagoProveedorRow,
} from '@/lib/types/cuenta-corriente'

export function PagosProveedorTable({
  pagos,
  destinosPagos,
  totalPagos,
  filtros,
  pageSizePagos,
  puedePagar,
  onAnular,
}: {
  pagos: PagoProveedorRow[]
  destinosPagos: Record<string, string>
  totalPagos: number
  filtros: FiltrosCuentaProveedor
  pageSizePagos: number
  puedePagar: boolean
  onAnular: (pago: PagoProveedorRow) => void
}) {
  const anchoEntrega = anchoMontos(
    pagos.map((p) => ({ valor: p.monto_entrega, moneda: p.moneda_entrega })),
  )
  const anchoAplicado = anchoMontos(
    pagos.map((p) => ({ valor: p.monto_aplicado, moneda: p.moneda_deuda })),
  )
  const anchoArs = anchoMontos(pagos.map((p) => ({ valor: p.monto_ars })))
  const hayFiltro = Boolean(
    filtros.desde || filtros.hasta || filtros.moneda || filtros.medio,
  ) || filtros.estadoPago !== 'todos'
  return (
    <Card as="section" padding="none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="font-display text-lg">Pagos</h2>
      </div>
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3">
        <div className="w-full sm:w-48">
          <SelectUrl
            id="filtro-medio-pago"
            param="medio"
            label="Medio de pago"
            valor={filtros.medio}
            valorPorDefecto=""
            paramPagina="paginaPagos"
            scroll={false}
            opciones={[{ value: '', label: 'Todos' }, ...MEDIOS_PAGO_PROVEEDOR]}
          />
        </div>
        <div className="w-full sm:w-40">
          <SelectUrl
            id="filtro-estado-pago"
            param="estadoPago"
            label="Estado"
            valor={filtros.estadoPago}
            valorPorDefecto="todos"
            paramPagina="paginaPagos"
            scroll={false}
            opciones={[...ESTADOS_PAGO]}
          />
        </div>
      </div>
      {pagos.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted">
          {hayFiltro
            ? 'No hay pagos que coincidan con el filtro.'
            : 'Todavía no hay pagos registrados para este proveedor.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <DataTable>
            <THead>
              <Th>Fecha</Th>
              <Th align="right">Entrega</Th>
              <Th align="right">Aplicado</Th>
              <Th align="right">Equiv. ARS</Th>
              <Th>Medio</Th>
              <Th>Destino</Th>
              <Th>Estado</Th>
              <Th align="right">
                <span className="sr-only">Acciones</span>
              </Th>
            </THead>
            <TBody>
              {pagos.map((p) => (
                <Tr
                  key={p.id_pago}
                  className={p.anulado ? 'opacity-60' : undefined}
                >
                  <Td className="whitespace-nowrap">{formatearFecha(p.fecha)}</Td>
                  <Td align="right" className="whitespace-nowrap">
                    <MontoColumna
                      valor={p.monto_entrega}
                      moneda={p.moneda_entrega}
                      ancho={anchoEntrega}
                    />
                    {p.cotizacion != null && (
                      <span className="block text-[11px] text-muted">
                        Cotiz. {p.cotizacion}
                      </span>
                    )}
                  </Td>
                  <Td align="right" className="whitespace-nowrap font-mono font-semibold">
                    <MontoColumna
                      valor={p.monto_aplicado}
                      moneda={p.moneda_deuda}
                      ancho={anchoAplicado}
                    />
                  </Td>
                  <Td align="right" className="whitespace-nowrap font-mono">
                    <MontoColumna valor={p.monto_ars} ancho={anchoArs} />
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
                  <Td align="right">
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
        </div>
      )}

      {totalPagos > pageSizePagos && (
        <div className="border-t border-border px-3">
          <PaginacionUrl
            page={filtros.paginaPagos}
            pageSize={pageSizePagos}
            total={totalPagos}
            param="paginaPagos"
            scroll={false}
          />
        </div>
      )}
    </Card>
  )
}
