'use client'

import Link from 'next/link'
import { Badge } from '@/components/ui/Badge'
import { Table, type Column } from '@/components/ui/Table'
import type { VentaListada } from '@/lib/dal/ventas/venta'
import { formatearMoneda } from '@/lib/utils/moneda'
import { formatearFecha } from '@/lib/fechas'

interface RevendedoraVentasTableProps {
  rows: VentaListada[]
  /** URL de esta vista: la venta la recibe en `?from=` para volver acá. */
  volverHref: string
}

export function RevendedoraVentasTable({ rows, volverHref }: RevendedoraVentasTableProps) {
  const from = encodeURIComponent(volverHref)
  const columns: Column<VentaListada>[] = [
    {
      key: 'numero',
      label: 'N°',
      render: (v) => (
        <Link href={`/ventas/${v.id_venta}?from=${from}`} className="font-mono whitespace-nowrap text-ink hover:underline">
          {v.numero}
        </Link>
      ),
    },
    {
      key: 'fecha',
      label: 'Fecha',
      render: (v) => (
        <Link href={`/ventas/${v.id_venta}?from=${from}`} className="font-mono text-ink hover:underline">
          {formatearFecha(v.fecha)}
        </Link>
      ),
    },
    {
      key: 'cliente',
      label: 'Cliente',
      render: (v) => v.cliente?.nombre_completo || v.cliente?.nombre || 'Consumidor final',
    },
    {
      key: 'lineas_count',
      label: 'Líneas',
      render: (v) => <span className="font-mono text-xs">{v.lineas_count}</span>,
    },
    {
      key: 'total',
      label: 'Total',
      render: (v) => <span className="font-mono font-medium">{formatearMoneda(Number(v.total))}</span>,
    },
    {
      key: 'estado_venta',
      label: 'Estado',
      render: (v) => (
        <Badge variant={v.estado_venta === 'registrada' ? 'success' : 'neutral'}>
          {v.estado_venta === 'registrada' ? 'Registrada' : 'Anulada'}
        </Badge>
      ),
    },
  ]

  return (
    <Table
      data={rows}
      columns={columns}
      getRowId={(v) => v.id_venta}
      emptyState={
        <div className="py-8 text-center text-sm text-muted">
          No hay ventas registradas por este revendedor.
        </div>
      }
    />
  )
}
