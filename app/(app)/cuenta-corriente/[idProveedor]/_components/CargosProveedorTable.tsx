'use client'

import Link from 'next/link'
import { Fragment } from 'react'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { Badge } from '@/components/ui/Badge'
import { Button, buttonClassName } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { anchoMontos, MontoColumna } from '@/components/ui/MontoColumna'
import { DataTable, TBody, Td, Th, THead, Tr } from '@/components/ui/TableParts'
import type { GrupoFacturaProveedor } from '@/lib/cuenta-corriente/dominio/agrupar-cargos'
import {
  ESTADO_CARGO_LABEL,
  estadoCargoProveedor,
} from '@/lib/cuenta-corriente/dominio/estado-cargo'
import {
  ESTADOS_FACTURA,
  type FiltrosCuentaProveedor,
} from '@/lib/cuenta-corriente/dominio/filtros-cuenta'
import { formatearFecha } from '@/lib/fechas'
import type { EstadoCargoProveedor } from '@/lib/types/cuenta-corriente'

const BADGE_ESTADO: Record<
  EstadoCargoProveedor,
  'success' | 'warning' | 'danger' | 'neutral'
> = {
  pagado: 'success',
  parcial: 'warning',
  vencido: 'danger',
  pendiente: 'neutral',
  sin_vencimiento: 'neutral',
  falta_costo: 'warning',
}

/** Un solo ancho por columna, contando también las partes de cada factura. */
function anchosDeCargos(grupos: GrupoFacturaProveedor[]) {
  const filas = grupos.flatMap((g) => {
    if (g.tipo === 'sin_valorizar') return []
    return g.tipo === 'saldo_inicial' ? [g.cargo] : [g, ...g.partes]
  })
  const medir = (campo: 'total' | 'pagado' | 'resta') =>
    anchoMontos(filas.map((f) => ({ valor: f[campo], moneda: f.moneda })))
  return { total: medir('total'), pagado: medir('pagado'), resta: medir('resta') }
}

export function CargosProveedorTable({
  exportHref,
  volverHref,
  grupos,
  totalFacturas,
  filtros,
  pageSizeFacturas,
  puedeEditar,
  puedeVerIngresos,
  pendingEliminar,
  onEliminarSaldoInicial,
}: {
  /** El Excel trae las facturas y también los pagos. */
  exportHref: string
  /** URL de esta cuenta, para que el detalle del ingreso vuelva acá. */
  volverHref: string
  grupos: GrupoFacturaProveedor[]
  totalFacturas: number
  filtros: FiltrosCuentaProveedor
  pageSizeFacturas: number
  puedeEditar: boolean
  puedeVerIngresos: boolean
  pendingEliminar: boolean
  onEliminarSaldoInicial: (idCargo: string) => void
}) {
  const ancho = anchosDeCargos(grupos)
  const from = encodeURIComponent(volverHref)
  const hayFiltro = Boolean(
    filtros.desde || filtros.hasta || filtros.moneda || filtros.remito,
  ) || filtros.estadoFactura !== 'todas'
  return (
    <Card as="section" padding="none">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="font-display text-lg">Facturas y cargos</h2>
        <a href={exportHref} download className={buttonClassName('secondary', 'sm')}>
          Exportar Excel
        </a>
      </div>
      <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3">
        <div className="w-full sm:w-48">
          <SelectUrl
            id="filtro-estado-factura"
            param="estadoFactura"
            label="Estado"
            valor={filtros.estadoFactura}
            valorPorDefecto="todas"
            paramPagina="paginaFacturas"
            scroll={false}
            opciones={[...ESTADOS_FACTURA]}
          />
        </div>
        <div className="w-full sm:w-72">
          <BusquedaUrl
            param="remito"
            valor={filtros.remito}
            placeholder="Buscar por número de remito"
            paramPagina="paginaFacturas"
            scroll={false}
          />
        </div>
      </div>
      {grupos.length === 0 ? (
        <p className="p-6 text-center text-sm text-muted">
          {hayFiltro
            ? 'No hay facturas que coincidan con el filtro.'
            : 'No hay cargos registrados para este proveedor.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <DataTable>
            <THead>
              <Th>Comprobante</Th>
              <Th>Fecha</Th>
              <Th>Vencimiento</Th>
              <Th align="right">Total</Th>
              <Th align="right">Pagado</Th>
              <Th align="right">Resta</Th>
              <Th>Estado</Th>
              <Th align="right">
                <span className="sr-only">Acciones</span>
              </Th>
            </THead>
            <TBody>
              {grupos.map((g) => {
                if (g.tipo === 'sin_valorizar') {
                  const ing = g.ingreso
                  return (
                    <Tr key={g.clave}>
                      <Td className="whitespace-nowrap">
                        <div className="font-medium text-text">
                          {ing.numero_remito
                            ? `Remito ${ing.numero_remito}${ing.numero_parte ? ` · Parte ${ing.numero_parte}` : ''}`
                            : 'Ingreso sin remito'}
                        </div>
                      </Td>
                      <Td className="tabular-nums">
                        {formatearFecha(ing.fecha)}
                      </Td>
                      <Td className="tabular-nums text-muted">
                        {ing.fecha_vencimiento
                          ? formatearFecha(ing.fecha_vencimiento)
                          : 'Sin vencimiento'}
                      </Td>
                      <Td align="right" className="text-muted">—</Td>
                      <Td align="right" className="text-muted">—</Td>
                      <Td align="right" className="text-muted">—</Td>
                      <Td className="whitespace-nowrap">
                        <Badge variant="warning">
                          {ESTADO_CARGO_LABEL.falta_costo}
                        </Badge>
                      </Td>
                      <Td align="right">
                        {puedeVerIngresos && (
                          <Link
                            href={`/inventario/ingresos/${ing.id_ingreso}?from=${from}`}
                            className={buttonClassName('ghost', 'sm', 'whitespace-nowrap')}
                          >
                            Cargar costo
                          </Link>
                        )}
                      </Td>
                    </Tr>
                  )
                }

                if (g.tipo === 'saldo_inicial') {
                  const c = g.cargo
                  const estado = estadoCargoProveedor(c)
                  return (
                    <Tr key={g.clave}>
                      <Td className="font-medium text-text">Saldo inicial</Td>
                      <Td className="tabular-nums">{formatearFecha(c.fecha)}</Td>
                      <Td className="tabular-nums text-muted">
                        {c.fecha_vencimiento
                          ? formatearFecha(c.fecha_vencimiento)
                          : 'Sin vencimiento'}
                      </Td>
                      <Td align="right" className="whitespace-nowrap font-mono">
                        <MontoColumna valor={c.total} moneda={c.moneda} ancho={ancho.total} />
                      </Td>
                      <Td align="right" className="whitespace-nowrap font-mono">
                        <MontoColumna valor={c.pagado} moneda={c.moneda} ancho={ancho.pagado} />
                      </Td>
                      <Td align="right" className="whitespace-nowrap font-mono font-semibold">
                        <MontoColumna valor={c.resta} moneda={c.moneda} ancho={ancho.resta} />
                      </Td>
                      <Td className="whitespace-nowrap">
                        <Badge variant={BADGE_ESTADO[estado]}>
                          {ESTADO_CARGO_LABEL[estado]}
                        </Badge>
                      </Td>
                      <Td align="right">
                        {puedeEditar && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={pendingEliminar}
                            onClick={() => onEliminarSaldoInicial(c.id_cargo)}
                          >
                            Eliminar
                          </Button>
                        )}
                      </Td>
                    </Tr>
                  )
                }

                const variasPartes = g.partes.length > 1
                const unica = g.partes[0]
                return (
                  <Fragment key={g.clave}>
                    <Tr>
                      <Td className="whitespace-nowrap">
                        <div className="font-medium text-text">
                          {g.numeroRemito
                            ? `Remito ${g.numeroRemito}${variasPartes ? ` (${g.partes.length} partes)` : ''}`
                            : 'Compra sin remito'}
                        </div>
                      </Td>
                      <Td className="tabular-nums">{formatearFecha(g.fecha)}</Td>
                      <Td className="tabular-nums text-muted">
                        {g.fechaVencimiento
                          ? formatearFecha(g.fechaVencimiento)
                          : 'Sin vencimiento'}
                      </Td>
                      <Td align="right" className="whitespace-nowrap font-mono">
                        <MontoColumna valor={g.total} moneda={g.moneda} ancho={ancho.total} />
                      </Td>
                      <Td align="right" className="whitespace-nowrap font-mono">
                        <MontoColumna valor={g.pagado} moneda={g.moneda} ancho={ancho.pagado} />
                      </Td>
                      <Td align="right" className="whitespace-nowrap font-mono font-semibold">
                        <MontoColumna valor={g.resta} moneda={g.moneda} ancho={ancho.resta} />
                      </Td>
                      <Td className="whitespace-nowrap">
                        <Badge variant={BADGE_ESTADO[g.estado]}>
                          {ESTADO_CARGO_LABEL[g.estado]}
                        </Badge>
                      </Td>
                      <Td align="right">
                        {!variasPartes &&
                          unica.id_ingreso &&
                          puedeVerIngresos && (
                            <Link
                              href={`/inventario/ingresos/${unica.id_ingreso}?from=${from}`}
                              className={buttonClassName('ghost', 'sm', 'whitespace-nowrap')}
                            >
                              Ver ingreso
                            </Link>
                          )}
                      </Td>
                    </Tr>
                    {variasPartes &&
                      g.partes.map((p) => {
                        const estParte = estadoCargoProveedor(p)
                        return (
                          <Tr key={p.id_cargo} className="bg-card-2/50">
                            <Td className="pl-8 text-xs text-muted">
                              Parte {p.numero_parte ?? 1}
                            </Td>
                            <Td className="text-xs tabular-nums text-muted">
                              {formatearFecha(p.fecha)}
                            </Td>
                            <Td className="text-xs tabular-nums text-muted">
                              {p.fecha_vencimiento
                                ? formatearFecha(p.fecha_vencimiento)
                                : 'Sin vencimiento'}
                            </Td>
                            <Td align="right" className="whitespace-nowrap font-mono">
                              <MontoColumna valor={p.total} moneda={p.moneda} ancho={ancho.total} />
                            </Td>
                            <Td align="right" className="whitespace-nowrap font-mono">
                              <MontoColumna valor={p.pagado} moneda={p.moneda} ancho={ancho.pagado} />
                            </Td>
                            <Td align="right" className="whitespace-nowrap font-mono font-semibold">
                              <MontoColumna valor={p.resta} moneda={p.moneda} ancho={ancho.resta} />
                            </Td>
                            <Td className="whitespace-nowrap">
                              <Badge variant={BADGE_ESTADO[estParte]}>
                                {ESTADO_CARGO_LABEL[estParte]}
                              </Badge>
                            </Td>
                            <Td align="right">
                              {p.id_ingreso && puedeVerIngresos && (
                                <Link
                                  href={`/inventario/ingresos/${p.id_ingreso}?from=${from}`}
                                  className={buttonClassName('ghost', 'sm', 'whitespace-nowrap')}
                                >
                                  Ver ingreso
                                </Link>
                              )}
                            </Td>
                          </Tr>
                        )
                      })}
                  </Fragment>
                )
              })}
            </TBody>
          </DataTable>
        </div>
      )}

      {totalFacturas > pageSizeFacturas && (
        <div className="border-t border-border px-3">
          <PaginacionUrl
            page={filtros.paginaFacturas}
            pageSize={pageSizeFacturas}
            total={totalFacturas}
            param="paginaFacturas"
            scroll={false}
          />
        </div>
      )}
    </Card>
  )
}
