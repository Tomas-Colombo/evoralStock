'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { Badge } from '@/components/ui/Badge'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { useToast } from '@/components/ui/Toast'
import type { IngresoConResumen } from '@/lib/types/inventario'
import { cancelarIngresoAction } from '../../_actions/ingresos'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { TableFrame, DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { formatearRemitoConParte } from '@/lib/inventario/dominio/remito'
import { formatearFecha } from '@/lib/fechas'

/** Abrir (link) y Eliminar (botón) van juntos en la fila: mismo aspecto. */
const ACCION_FILA =
  'rounded-[4px] px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink'

/** Qué se borra, con los datos del ingreso: así se nota si es el equivocado. */
function descripcionEliminar(r: IngresoConResumen): string {
  const remitoFmt = formatearRemitoConParte(r.numero_remito, r.numero_parte)
  const remito = remitoFmt ? `, remito ${remitoFmt}` : ''
  const cual = `${r.proveedor?.nombre ?? 'sin proveedor'}${remito}, del ${formatearFecha(r.fecha)}`
  if (!r.confirmado) {
    return `Se borra el borrador (${cual}) con sus líneas. Todavía no sumó stock, así que el inventario no cambia.`
  }
  const una = r.total_cantidad === 1
  return `${una ? 'Sale' : 'Salen'} del stock ${una ? 'la unidad' : `las ${r.total_cantidad} unidades`} de este ingreso (${cual}) y se borran los productos que se crearon con él, si no tienen otro ingreso. Solo se puede si ninguna unidad se vendió, reservó o apartó. No se puede deshacer.`
}

export function IngresosTable({
  rows,
  page,
  pageSize,
  total,
  puedeVerCostos,
  puedeCrear = true,
  puedeEliminar,
  hayFiltros = false,
}: {
  rows: IngresoConResumen[]
  page: number
  pageSize: number
  total: number
  puedeVerCostos: boolean
  puedeCrear?: boolean
  puedeEliminar: boolean
  hayFiltros?: boolean
}) {
  const toast = useToast()
  const [pending, start] = useTransition()
  const [target, setTarget] = useState<IngresoConResumen | null>(null)

  function eliminar() {
    const row = target
    setTarget(null)
    if (!row) return
    start(async () => {
      const res = await cancelarIngresoAction({ idIngreso: row.id_ingreso })
      if (!res.ok) {
        return toast.error(
          'No se pudo eliminar',
          mensajeDeError(res.reason, { accion: 'eliminar ingresos' }),
        )
      }
      if (res.data?.modo === 'borrador') {
        toast.success('Borrador eliminado')
      } else {
        const partes = [`${res.data?.itemsBaja ?? 0} ítem(s)`]
        if ((res.data?.productosEliminados ?? 0) > 0) {
          partes.push(`${res.data!.productosEliminados} producto(s) nuevo(s)`)
        }
        toast.success('Ingreso eliminado', `Se eliminaron ${partes.join(' y ')} del inventario`)
      }
      // La action revalida el listado: la fila sale sola y la página se completa.
    })
  }

  if (rows.length === 0 && hayFiltros) {
    return (
      <Card padding="none" className="border-dashed p-10 text-center">
        <p className="text-sm text-muted mb-4">Ningún ingreso coincide con los filtros.</p>
        <Link href="/inventario/ingresos">
          <Button variant="secondary" size="sm">Limpiar filtros</Button>
        </Link>
      </Card>
    )
  }

  if (rows.length === 0) {
    return (
      <Card padding="none" className="border-dashed p-10 text-center">
        <p className="font-display text-lg mb-2">Sin ingresos registrados</p>
        <p className="text-sm text-muted mb-4">
          Registrá el primer ingreso de mercadería (compra o consignación).
        </p>
        {puedeCrear && (
          <Link href="/inventario/ingresos/nuevo">
            <Button>Nuevo ingreso</Button>
          </Link>
        )}
      </Card>
    )
  }

  return (
    <div className="space-y-3">
      <TableFrame>
      <DataTable>
        <THead>
          <Th>Fecha</Th>
          <Th>Proveedor</Th>
          <Th>Tipo</Th>
          <Th>Remito</Th>
          <Th align="right">Líneas</Th>
          <Th align="right">Unidades</Th>
          {puedeVerCostos && <Th align="right">Costo total</Th>}
          <Th>Estado</Th>
          <Th></Th>
        </THead>
        <TBody>
          {rows.map((r) => {
            const cancelado = !!r.cancelado_at
            return (
              <Tr key={r.id_ingreso}>
                <Td>{formatearFecha(r.fecha)}</Td>
                <Td>{r.proveedor?.nombre ?? '—'}</Td>
                <Td>
                  <Badge variant={r.tipo_ingreso === 'compra' ? 'info' : 'warning'}>{r.tipo_ingreso}</Badge>
                </Td>
                <Td className="font-mono text-xs">{formatearRemitoConParte(r.numero_remito, r.numero_parte) ?? '—'}</Td>
                <Td align="right" className="font-mono">{r.total_lineas}</Td>
                <Td align="right" className="font-mono">{r.total_cantidad}</Td>
                {puedeVerCostos && (
                  <Td align="right" className="font-mono">
                    {r.costo_pendiente ? (
                      <span className="text-xs text-muted">Costo pendiente</span>
                    ) : r.total_costo != null ? (
                      `$ ${r.total_costo.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`
                    ) : (
                      '—'
                    )}
                  </Td>
                )}
                <Td>
                  {cancelado ? (
                    <Badge variant="neutral">Cancelado</Badge>
                  ) : (
                    <Badge variant={r.confirmado ? 'success' : 'neutral'}>
                      {r.confirmado ? 'Confirmado' : 'Borrador'}
                    </Badge>
                  )}
                </Td>
                <Td align="right">
                  <div className="-mr-2 flex items-center justify-end gap-0.5 whitespace-nowrap">
                    <Link
                      href={`/inventario/ingresos/${r.id_ingreso}`}
                      className={ACCION_FILA}
                    >
                      Abrir
                    </Link>
                    {!cancelado && puedeEliminar && (
                      <Button
                        variant="bare"
                        type="button"
                        onClick={() => setTarget(r)}
                        disabled={pending}
                        className={ACCION_FILA}
                      >
                        Eliminar
                      </Button>
                    )}
                  </div>
                </Td>
              </Tr>
            )
          })}
        </TBody>
      </DataTable>
      </TableFrame>

      <PaginacionUrl
        param="page"
        page={page}
        pageSize={pageSize}
        total={total}
      />

      <ConfirmDialog
        open={!!target}
        title={target?.confirmado ? 'Eliminar ingreso' : 'Eliminar borrador'}
        description={target ? descripcionEliminar(target) : undefined}
        confirmLabel="Eliminar"
        variant="danger"
        cancelLabel="Volver"
        onConfirm={eliminar}
        onCancel={() => setTarget(null)}
      />
    </div>
  )
}
