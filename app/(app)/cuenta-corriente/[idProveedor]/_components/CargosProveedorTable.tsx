'use client'

import Link from 'next/link'
import { Fragment } from 'react'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { DataTable, TBody, Td, Th, THead, Tr, TableFrame } from '@/components/ui/TableParts'
import type { GrupoFacturaProveedor } from '@/lib/cuenta-corriente/dominio/agrupar-cargos'
import {
  ESTADO_CARGO_LABEL,
  estadoCargoProveedor,
} from '@/lib/cuenta-corriente/dominio/estado-cargo'
import { formatearFecha } from '@/lib/fechas'
import type { EstadoCargoProveedor } from '@/lib/types/cuenta-corriente'
import { formatearMontoMoneda } from '@/lib/utils/moneda'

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

export function CargosProveedorTable({
  volverHref,
  grupos,
  totalFacturas,
  paginaFacturas,
  pageSizeFacturas,
  puedeEditar,
  puedeVerIngresos,
  pendingEliminar,
  onEliminarSaldoInicial,
}: {
  /** URL de esta cuenta, para que el detalle del ingreso vuelva acá. */
  volverHref: string
  grupos: GrupoFacturaProveedor[]
  totalFacturas: number
  paginaFacturas: number
  pageSizeFacturas: number
  puedeEditar: boolean
  puedeVerIngresos: boolean
  pendingEliminar: boolean
  onEliminarSaldoInicial: (idCargo: string) => void
}) {
  const from = encodeURIComponent(volverHref)
  return (
    <Card className="space-y-4">
      <h2 className="text-sm font-semibold text-text">Facturas y cargos</h2>
      {grupos.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">
          {paginaFacturas > 1
            ? 'No hay facturas en esta página.'
            : 'No hay cargos registrados para este proveedor.'}
        </p>
      ) : (
        <TableFrame>
          <DataTable>
            <THead>
              <Tr>
                <Th>Comprobante</Th>
                <Th>Fecha</Th>
                <Th>Vencimiento</Th>
                <Th align="right">Total</Th>
                <Th align="right">Pagado</Th>
                <Th align="right">Resta</Th>
                <Th>Estado</Th>
                <Th align="right">Acciones</Th>
              </Tr>
            </THead>
            <TBody>
              {grupos.map((g) => {
                if (g.tipo === 'sin_valorizar') {
                  const ing = g.ingreso
                  return (
                    <Tr key={g.clave}>
                      <Td>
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
                      <Td className="text-right text-muted">—</Td>
                      <Td className="text-right text-muted">—</Td>
                      <Td className="text-right text-muted">—</Td>
                      <Td>
                        <Badge variant="warning">
                          {ESTADO_CARGO_LABEL.falta_costo}
                        </Badge>
                      </Td>
                      <Td className="text-right">
                        {puedeVerIngresos && (
                          <Link
                            href={`/inventario/ingresos/${ing.id_ingreso}?from=${from}`}
                            className="text-xs font-medium text-ink hover:underline"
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
                      <Td className="text-right tabular-nums">
                        {formatearMontoMoneda(c.total, c.moneda)}
                      </Td>
                      <Td className="text-right tabular-nums">
                        {formatearMontoMoneda(c.pagado, c.moneda)}
                      </Td>
                      <Td className="text-right font-medium tabular-nums">
                        {formatearMontoMoneda(c.resta, c.moneda)}
                      </Td>
                      <Td>
                        <Badge variant={BADGE_ESTADO[estado]}>
                          {ESTADO_CARGO_LABEL[estado]}
                        </Badge>
                      </Td>
                      <Td className="text-right">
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
                      <Td>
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
                      <Td className="text-right tabular-nums">
                        {formatearMontoMoneda(g.total, g.moneda)}
                      </Td>
                      <Td className="text-right tabular-nums">
                        {formatearMontoMoneda(g.pagado, g.moneda)}
                      </Td>
                      <Td className="text-right font-medium tabular-nums">
                        {formatearMontoMoneda(g.resta, g.moneda)}
                      </Td>
                      <Td>
                        <Badge variant={BADGE_ESTADO[g.estado]}>
                          {ESTADO_CARGO_LABEL[g.estado]}
                        </Badge>
                      </Td>
                      <Td className="text-right">
                        {!variasPartes &&
                          unica.id_ingreso &&
                          puedeVerIngresos && (
                            <Link
                              href={`/inventario/ingresos/${unica.id_ingreso}?from=${from}`}
                              className="text-xs font-medium text-ink hover:underline"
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
                            <Td className="text-right text-xs tabular-nums">
                              {formatearMontoMoneda(p.total, p.moneda)}
                            </Td>
                            <Td className="text-right text-xs tabular-nums">
                              {formatearMontoMoneda(p.pagado, p.moneda)}
                            </Td>
                            <Td className="text-right text-xs font-medium tabular-nums">
                              {formatearMontoMoneda(p.resta, p.moneda)}
                            </Td>
                            <Td>
                              <Badge variant={BADGE_ESTADO[estParte]}>
                                {ESTADO_CARGO_LABEL[estParte]}
                              </Badge>
                            </Td>
                            <Td className="text-right">
                              {p.id_ingreso && puedeVerIngresos && (
                                <Link
                                  href={`/inventario/ingresos/${p.id_ingreso}?from=${from}`}
                                  className="text-xs text-ink hover:underline"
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
        </TableFrame>
      )}

      <PaginacionUrl
        page={paginaFacturas}
        pageSize={pageSizeFacturas}
        total={totalFacturas}
        param="paginaFacturas"
      />
    </Card>
  )
}
