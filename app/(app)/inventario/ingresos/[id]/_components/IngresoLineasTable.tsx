'use client'

import { Button } from '@/components/ui/Button'
import { NumberInput } from '@/components/ui/NumberInput'
import { TableFrame, DataTable, THead, TBody, TFoot, Tr, Th, Td } from '@/components/ui/TableParts'
import { costoVigenteDeLinea } from '@/lib/inventario/dominio/correccion-costo'
import type { CorreccionCostoDetalle } from '@/lib/dal/inventario/correccion-costo'
import type { IngresoMercaderiaDetalleRow } from '@/lib/types/inventario'

interface IngresoLineasTableProps {
  detalles: IngresoMercaderiaDetalleRow[]
  mostrarCostos: boolean
  readonly: boolean
  puedeCargarCostos: boolean
  puedeCorregirCosto?: boolean
  correccionesPorDetalle?: Record<string, CorreccionCostoDetalle>
  pending: boolean
  totalCantidad: number
  totalCosto: number | null
  hayCostoPendiente: boolean
  costosPendientes: Record<string, string>
  onCostoPendienteChange: (idDetalle: string, value: string) => void
  onGuardarCostoPendiente: (idDetalle: string) => void
  onRemoveLinea: (idDetalle: string) => void
  onCorregirCosto?: (idProducto: string, nombreProducto: string) => void
  productoNombre: (idProducto: string) => string
}

function fmtArs(valor: number): string {
  return `$ ${Number(valor).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
}

export function IngresoLineasTable({
  detalles,
  mostrarCostos,
  readonly,
  puedeCargarCostos,
  puedeCorregirCosto = false,
  correccionesPorDetalle = {},
  pending,
  totalCantidad,
  totalCosto,
  hayCostoPendiente,
  costosPendientes,
  onCostoPendienteChange,
  onGuardarCostoPendiente,
  onRemoveLinea,
  onCorregirCosto,
  productoNombre,
}: IngresoLineasTableProps) {
  const mostrarColAccion = !readonly || (readonly && puedeCorregirCosto)

  // Un solo botón "Corregir costo" por producto (en su primera línea con costo cargado)
  const primeraLineaConCostoPorProducto = new Set<string>()
  const idsPrimeraLinea = new Set<string>()
  for (const d of detalles) {
    if (d.costo_unitario != null && !primeraLineaConCostoPorProducto.has(d.id_producto)) {
      primeraLineaConCostoPorProducto.add(d.id_producto)
      idsPrimeraLinea.add(d.id_detalle)
    }
  }

  return (
    <TableFrame>
      <DataTable>
        <THead>
          <Th>Producto</Th>
          <Th>Talle</Th>
          <Th align="right">Cantidad</Th>
          {mostrarCostos && <Th align="right">Costo unit.</Th>}
          {mostrarCostos && <Th align="right">Subtotal</Th>}
          {mostrarColAccion && <Th></Th>}
        </THead>
        <TBody>
          {detalles.length === 0 ? (
            <Tr>
              <Td
                align="center"
                colSpan={mostrarCostos ? (mostrarColAccion ? 6 : 5) : (mostrarColAccion ? 4 : 3)}
                className="px-4 py-6 text-muted"
              >
                Sin líneas. Agregá al menos una antes de confirmar.
              </Td>
            </Tr>
          ) : (
            detalles.map((d) => {
              const corr = correccionesPorDetalle[d.id_detalle]
              const costoEfectivo = costoVigenteDeLinea(d.costo_unitario, corr?.costoNuevo)
              const nombre = productoNombre(d.id_producto)

              return (
                <Tr key={d.id_detalle}>
                  <Td>{nombre}</Td>
                  <Td>{d.talle ?? <span className="text-muted">—</span>}</Td>
                  <Td align="right" className="font-mono">{d.cantidad}</Td>
                  {mostrarCostos && (
                    <Td align="right" className="font-mono">
                      {d.costo_unitario != null ? (
                        corr ? (
                          <div className="space-y-0.5 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <span className="text-xs text-muted line-through">
                                {corr.moneda === 'USD' && d.costo_original_usd != null
                                  ? `US$ ${d.costo_original_usd.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                  : fmtArs(d.costo_unitario)}
                              </span>
                              <span className="font-semibold text-text">
                                {corr.moneda === 'USD' && corr.costoNuevoUsd != null
                                  ? `US$ ${corr.costoNuevoUsd.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${fmtArs(corr.costoNuevo)})`
                                  : fmtArs(corr.costoNuevo)}
                              </span>
                            </div>
                            <div className="font-sans text-[11px] text-muted">
                              {[
                                corr.motivo ? `Motivo: ${corr.motivo}` : null,
                                corr.usuarioNombre ?? null,
                                new Date(corr.createdAt).toLocaleDateString('es-AR'),
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        ) : (
                          fmtArs(d.costo_unitario)
                        )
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
                            aria-label={`Completar costo para ${nombre}`}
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
                      {costoEfectivo != null ? (
                        fmtArs(d.cantidad * costoEfectivo)
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                  )}
                  {mostrarColAccion && (
                    <Td align="right">
                      {!readonly ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => onRemoveLinea(d.id_detalle)}
                          disabled={pending}
                        >
                          Quitar
                        </Button>
                      ) : (
                        idsPrimeraLinea.has(d.id_detalle) &&
                        onCorregirCosto && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onCorregirCosto(d.id_producto, nombre)}
                            disabled={pending}
                          >
                            Corregir costo
                          </Button>
                        )
                      )}
                    </Td>
                  )}
                </Tr>
              )
            })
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
                  : fmtArs(totalCosto ?? 0)}
              </Td>
            )}
            {mostrarColAccion && <Td></Td>}
          </Tr>
        </TFoot>
      </DataTable>
    </TableFrame>
  )
}
