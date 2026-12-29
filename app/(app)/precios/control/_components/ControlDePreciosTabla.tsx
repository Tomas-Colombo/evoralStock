'use client'

import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { DataTable, TBody, TableFrame, Td, Tr } from '@/components/ui/TableParts'
import type { GrupoCategoria } from '@/lib/precios/dominio/agrupar'
import { etiquetaMotivoPrecio } from '@/lib/precios/dominio/motivo-precio'
import type { ControlPreciosRow } from '@/lib/types/precios'
import { ReglaLink } from '../../_components/ReglaLink'
import { ControlTableHead } from './ControlTableHead'

const fmt = (n: number | null) =>
  n == null ? '—' : `$ ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`

function badgeDeFila(r: ControlPreciosRow, puedeComparar: boolean) {
  if (!puedeComparar && r.motivo == null) {
    return <span className="text-muted">—</span>
  }
  const label = etiquetaMotivoPrecio(r.motivo)
  if (r.motivo === 'sin-precio') return <Badge variant="danger">{label}</Badge>
  if (r.tipo === 'pendiente') return <Badge variant="warning">{label}</Badge>
  if (r.tipo === 'aviso') return <Badge variant="neutral">{label}</Badge>
  return <Badge variant="success">{label}</Badge>
}

export function ControlDePreciosTabla({
  grupos,
  total,
  pagina,
  pageSize,
  selected,
  puedeVerCostos,
  puedeVerMargenes,
  pending,
  hayFiltrosActivos,
  volverHref,
  onToggleSelected,
  onRecalcularUno,
  onLimpiarFiltros,
}: {
  grupos: GrupoCategoria<ControlPreciosRow>[]
  total: number
  pagina: number
  pageSize: number
  selected: Set<string>
  puedeVerCostos: boolean
  puedeVerMargenes: boolean
  pending: boolean
  hayFiltrosActivos: boolean
  volverHref: string
  onToggleSelected: (id: string) => void
  onRecalcularUno: (id: string) => void
  onLimpiarFiltros: () => void
}) {
  const colCount = 10 - (puedeVerCostos ? 0 : 1) - (puedeVerMargenes ? 0 : 3)

  if (grupos.length === 0) {
    return (
      <TableFrame>
        <DataTable>
          <ControlTableHead puedeVerCostos={puedeVerCostos} puedeVerMargenes={puedeVerMargenes} />
          <TBody>
            <Tr>
              <Td align="center" colSpan={colCount} className="px-3 py-6 text-muted">
                <div className="space-y-2">
                  <p>
                    {hayFiltrosActivos
                      ? 'Nada coincide con los filtros actuales.'
                      : 'No hay precios pendientes.'}
                  </p>
                  {hayFiltrosActivos && (
                    <Button size="sm" variant="secondary" onClick={onLimpiarFiltros}>
                      Limpiar filtros
                    </Button>
                  )}
                </div>
              </Td>
            </Tr>
          </TBody>
        </DataTable>
      </TableFrame>
    )
  }

  return (
    <div className="space-y-6">
      {grupos.map((grupo) => (
        <div key={grupo.idCategoria ?? '__sin_categoria__'} className="space-y-2">
          <h3 className="text-sm font-semibold">
            {grupo.nombre} ({grupo.filas.length})
          </h3>
          <TableFrame>
            <DataTable>
              <ControlTableHead puedeVerCostos={puedeVerCostos} puedeVerMargenes={puedeVerMargenes} />
              <TBody>
                {grupo.filas.map((r) => (
                  <Tr
                    key={r.id_producto}
                    className={selected.has(r.id_producto) ? 'bg-line/60' : ''}
                  >
                    <Td className="px-3 py-3">
                      <Checkbox
                        aria-label={`Seleccionar ${r.nombre}`}
                        checked={selected.has(r.id_producto)}
                        onChange={() => onToggleSelected(r.id_producto)}
                      />
                    </Td>
                    <Td className="px-3 py-3">
                      <div className="font-medium">{r.nombre}</div>
                      {r.sku && <div className="font-mono text-xs text-muted">{r.sku}</div>}
                    </Td>
                    <Td className="px-3 py-3">
                      {r.categoria_nombre ?? <span className="text-muted">—</span>}
                    </Td>
                    {puedeVerMargenes && (
                      <Td className="px-3 py-3 text-xs">
                        {r.id_regla_margen_resuelta == null ? (
                          <span className="text-muted italic">Sin regla</span>
                        ) : (
                          <ReglaLink idRegla={r.id_regla_margen_resuelta} from={volverHref}>
                            {r.regla_margen_nombre ?? 'Ver regla'}
                          </ReglaLink>
                        )}
                      </Td>
                    )}
                    {puedeVerCostos && (
                      <Td align="right" className="px-3 py-3 font-mono">{fmt(r.costo_vigente)}</Td>
                    )}
                    <Td align="right" className="px-3 py-3 font-mono">{fmt(r.precio_venta)}</Td>
                    {puedeVerMargenes && (
                      <Td align="right" className="px-3 py-3 font-mono">{fmt(r.precio_proyectado)}</Td>
                    )}
                    {puedeVerMargenes && (
                      <Td align="right" className="px-3 py-3 font-mono">
                        {r.diferencia_pct == null ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <span
                            className={
                              r.diferencia_pct > 0
                                ? 'text-success'
                                : r.diferencia_pct < 0
                                  ? 'text-alerta-ink'
                                  : ''
                            }
                          >
                            {r.diferencia_pct > 0 ? '+' : ''}
                            {r.diferencia_pct}%
                          </span>
                        )}
                      </Td>
                    )}
                    <Td className="px-3 py-3">{badgeDeFila(r, puedeVerCostos && puedeVerMargenes)}</Td>
                    <Td align="right" className="px-3 py-3">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onRecalcularUno(r.id_producto)}
                        disabled={pending || r.costo_vigente == null}
                      >
                        Recalcular
                      </Button>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </DataTable>
          </TableFrame>
        </div>
      ))}

      <PaginacionUrl page={pagina} pageSize={pageSize} total={total} param="pagina" scroll={false} />
    </div>
  )
}
