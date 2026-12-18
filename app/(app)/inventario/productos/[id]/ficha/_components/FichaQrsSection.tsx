'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import type { ItemProductoRow } from '@/lib/types/inventario'

const QRS_LISTADO_INICIAL = 50

export function FichaQrsSection({
  itemsImprimiblesFiltrados,
  incluirReservados,
}: {
  itemsImprimiblesFiltrados: ItemProductoRow[]
  incluirReservados: boolean
}) {
  const [verTodosQrs, setVerTodosQrs] = useState(false)

  const qrsVisibles = verTodosQrs
    ? itemsImprimiblesFiltrados
    : itemsImprimiblesFiltrados.slice(0, QRS_LISTADO_INICIAL)

  return (
    <Card as="section" padding="none" className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Listado de QRs por ítem</h3>
          <p className="mt-0.5 text-xs text-muted">
            Reimprimí una etiqueta puntual si se perdió o se dañó en el local.
          </p>
        </div>
        {itemsImprimiblesFiltrados.length > 0 && (
          <span className="text-xs font-mono text-muted">
            {itemsImprimiblesFiltrados.length}{' '}
            {itemsImprimiblesFiltrados.length === 1 ? 'unidad imprimible' : 'unidades imprimibles'}
          </span>
        )}
      </div>

      {itemsImprimiblesFiltrados.length === 0 ? (
        <p className="text-sm text-muted">
          No hay unidades {incluirReservados ? 'disponibles ni reservadas' : 'disponibles'} para
          imprimir con los filtros actuales.
        </p>
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <DataTable>
              <THead>
                <Th className="py-2 pr-3">Código QR</Th>
                <Th className="py-2 pr-3">Talle</Th>
                <Th className="py-2 pr-3">Estado</Th>
                <Th align="right" className="py-2 pl-3">Etiqueta</Th>
              </THead>
              <TBody>
                {qrsVisibles.map((it) => (
                  <Tr key={it.id_item}>
                    <Td className="py-2 pr-3 font-mono text-xs">
                      <Link
                        href={`/inventario/ficha/${encodeURIComponent(it.qr_code)}`}
                        className="underline decoration-line-2 underline-offset-2 hover:decoration-ink"
                      >
                        {it.qr_code}
                      </Link>
                    </Td>
                    <Td className="py-2 pr-3 text-sm">{it.talle ?? 'Sin talle'}</Td>
                    <Td className="py-2 pr-3">
                      <Badge variant={it.estado_item === 'disponible' ? 'success' : 'info'}>
                        {it.estado_item === 'disponible' ? 'Disponible' : 'Reservado'}
                      </Badge>
                    </Td>
                    <Td align="right" className="py-2 pl-3">
                      <Link
                        href={`/inventario/imprimir-etiquetas?qrs=${encodeURIComponent(it.qr_code)}`}
                        className="text-xs font-semibold text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
                      >
                        Imprimir etiqueta
                      </Link>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
          </div>

          {itemsImprimiblesFiltrados.length > QRS_LISTADO_INICIAL && (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setVerTodosQrs((prev) => !prev)}
              >
                {verTodosQrs
                  ? 'Mostrar menos'
                  : `Ver todos (${itemsImprimiblesFiltrados.length})`}
              </Button>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
