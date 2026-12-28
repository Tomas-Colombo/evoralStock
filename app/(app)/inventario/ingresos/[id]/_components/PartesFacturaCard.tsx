import Link from 'next/link'
import { Badge } from '@/components/ui/Badge'
import { DataTable, TBody, Td, TFoot, Th, THead, Tr, TableFrame } from '@/components/ui/TableParts'
import type { IngresoConResumen } from '@/lib/types/inventario'
import { formatearFecha } from '@/lib/fechas'

function fmtArs(valor: number): string {
  return `$ ${Number(valor).toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
}

/**
 * Muestra todas las partes de una misma factura/remito cuando tiene más de una,
 * marcando la actual y sumando unidades y costo total (si tiene `ver_costos`).
 */
export function PartesFacturaCard({
  partes,
  actualId,
  numeroRemito,
  puedeVerCostos,
}: {
  partes: IngresoConResumen[]
  actualId: string
  numeroRemito: string
  puedeVerCostos: boolean
}) {
  if (partes.length <= 1) return null

  const totalUnidades = partes.reduce((acc, p) => acc + Number(p.total_cantidad), 0)
  const hayCostoPendiente = partes.some((p) => p.costo_pendiente || p.total_costo == null)
  const totalCosto =
    puedeVerCostos && !hayCostoPendiente
      ? partes.reduce((acc, p) => acc + Number(p.total_costo ?? 0), 0)
      : null

  return (
    <TableFrame>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-4 py-3">
        <h3 className="font-display text-lg">Partes de la factura {numeroRemito}</h3>
        <span className="font-mono text-xs text-muted">{partes.length} partes</span>
      </div>
      <DataTable>
          <THead>
            <Th>Parte</Th>
            <Th>Fecha</Th>
            <Th align="right">Unidades</Th>
            {puedeVerCostos && <Th align="right">Costo</Th>}
            <Th align="right"></Th>
          </THead>
          <TBody>
            {partes.map((p) => {
              const esActual = p.id_ingreso === actualId
              return (
                <Tr key={p.id_ingreso} className={esActual ? 'bg-card-2' : undefined}>
                  <Td className="font-mono text-xs">
                    <div className="flex items-center gap-2">
                      <span>Parte {p.numero_parte}</span>
                      {esActual && <Badge variant="info">Actual</Badge>}
                    </div>
                  </Td>
                  <Td className="text-xs text-muted">
                    {formatearFecha(p.fecha)}
                  </Td>
                  <Td align="right" className="font-mono">{p.total_cantidad}</Td>
                  {puedeVerCostos && (
                    <Td align="right" className="font-mono">
                      {p.costo_pendiente || p.total_costo == null ? (
                        <span className="text-xs text-muted">Pendiente</span>
                      ) : (
                        fmtArs(p.total_costo)
                      )}
                    </Td>
                  )}
                  <Td align="right">
                    {esActual ? (
                      <span className="text-xs text-muted">—</span>
                    ) : (
                      <Link
                        href={`/inventario/ingresos/${p.id_ingreso}`}
                        className="rounded-[4px] px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
                      >
                        Abrir
                      </Link>
                    )}
                  </Td>
                </Tr>
              )
            })}
          </TBody>
          <TFoot>
            <Tr className="border-t bg-card-2">
              <Td className="font-semibold" colSpan={2}>Total factura</Td>
              <Td align="right" className="font-mono font-semibold">{totalUnidades}</Td>
              {puedeVerCostos && (
                <Td align="right" className="font-mono font-semibold">
                  {hayCostoPendiente ? 'Pendiente' : fmtArs(totalCosto ?? 0)}
                </Td>
              )}
              <Td></Td>
            </Tr>
          </TFoot>
        </DataTable>
      </TableFrame>
  )
}
