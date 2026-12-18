'use client'

import { Button } from '@/components/ui/Button'
import { NumberInput } from '@/components/ui/NumberInput'
import { TableFrame, DataTable, THead, TBody, TFoot, Tr, Th, Td } from '@/components/ui/TableParts'
import type { IngresoMercaderiaDetalleRow } from '@/lib/types/inventario'

interface IngresoLineasTableProps {
  detalles: IngresoMercaderiaDetalleRow[]
  mostrarCostos: boolean
  readonly: boolean
  puedeCargarCostos: boolean
  pending: boolean
  totalCantidad: number
  totalCosto: number | null
  hayCostoPendiente: boolean
  costosPendientes: Record<string, string>
  onCostoPendienteChange: (idDetalle: string, value: string) => void
  onGuardarCostoPendiente: (idDetalle: string) => void
  onRemoveLinea: (idDetalle: string) => void
  productoNombre: (idProducto: string) => string
}

export function IngresoLineasTable({
  detalles,
  mostrarCostos,
  readonly,
  puedeCargarCostos,
  pending,
  totalCantidad,
  totalCosto,
  hayCostoPendiente,
  costosPendientes,
  onCostoPendienteChange,
  onGuardarCostoPendiente,
  onRemoveLinea,
  productoNombre,
}: IngresoLineasTableProps) {
  return (
    <TableFrame>
      <DataTable>
        <THead>
          <Th>Producto</Th>
          <Th>Talle</Th>
          <Th align="right">Cantidad</Th>
          {mostrarCostos && <Th align="right">Costo unit.</Th>}
          {mostrarCostos && <Th align="right">Subtotal</Th>}
          {!readonly && <Th></Th>}
        </THead>
        <TBody>
          {detalles.length === 0 ? (
            <Tr>
              <Td
                align="center"
                colSpan={mostrarCostos ? (readonly ? 5 : 6) : (readonly ? 3 : 4)}
                className="px-4 py-6 text-muted"
              >
                Sin líneas. Agregá al menos una antes de confirmar.
              </Td>
            </Tr>
          ) : (
            detalles.map((d) => (
              <Tr key={d.id_detalle}>
                <Td>{productoNombre(d.id_producto)}</Td>
                <Td>{d.talle ?? <span className="text-muted">—</span>}</Td>
                <Td align="right" className="font-mono">{d.cantidad}</Td>
                {mostrarCostos && (
                  <Td align="right" className="font-mono">
                    {d.costo_unitario != null ? (
                      `$ ${Number(d.costo_unitario).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`
                    ) : readonly && puedeCargarCostos ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          onGuardarCostoPendiente(d.id_detalle)
                        }}
                        className="flex items-center justify-end gap-1.5"
                      >
                        <NumberInput
                          thousands
                          placeholder="Costo"
                          aria-label={`Completar costo para ${productoNombre(d.id_producto)}`}
                          value={costosPendientes[d.id_detalle] ?? ''}
                          onChange={(e) => onCostoPendienteChange(d.id_detalle, e.target.value)}
                          className="w-24 text-right"
                          disabled={pending}
                        />
                        <Button
                          size="sm"
                          type="submit"
                          disabled={pending || !costosPendientes[d.id_detalle]}
                        >
                          Guardar
                        </Button>
                      </form>
                    ) : (
                      <span className="text-muted">Pendiente</span>
                    )}
                  </Td>
                )}
                {mostrarCostos && (
                  <Td align="right" className="font-mono">
                    {d.costo_unitario != null ? (
                      `$ ${(d.cantidad * d.costo_unitario).toLocaleString('es-AR', { maximumFractionDigits: 0 })}`
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </Td>
                )}
                {!readonly && (
                  <Td align="right">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onRemoveLinea(d.id_detalle)}
                      disabled={pending}
                    >
                      Quitar
                    </Button>
                  </Td>
                )}
              </Tr>
            ))
          )}
        </TBody>
        <TFoot>
          <Tr className="border-t bg-card-2">
            <Td className="font-semibold" colSpan={2}>Total</Td>
            <Td align="right" className="font-mono font-semibold">{totalCantidad}</Td>
            {mostrarCostos && <Td></Td>}
            {mostrarCostos && (
              <Td align="right" className="font-mono font-semibold">
                {hayCostoPendiente
                  ? 'Pendiente'
                  : `$ ${totalCosto?.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`}
              </Td>
            )}
            {!readonly && <Td></Td>}
          </Tr>
        </TFoot>
      </DataTable>
    </TableFrame>
  )
}
