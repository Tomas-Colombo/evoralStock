'use client'

import Link from 'next/link'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { TIPOS_LABEL } from '@/components/inventario/ProveedorFields'
import { Badge } from '@/components/ui/Badge'
import { Card } from '@/components/ui/Card'
import { Field } from '@/components/ui/Field'
import { Table, type Column } from '@/components/ui/Table'
import { TableFrame } from '@/components/ui/TableParts'
import type { ProveedorRow, TipoProveedor } from '@/lib/types/inventario'
import { OPCIONES_ESTADO_ACTIVO, type EstadoActivoFiltro } from '@/lib/utils/estadoActivo'

type Row = ProveedorRow & { wa: string | null }

export function ProveedoresTableClient({
  rows,
  tiposPermitidos,
  busqueda,
  tipo,
  estado,
  page,
  pageSize,
  total,
}: {
  rows: Row[]
  tiposPermitidos: readonly TipoProveedor[]
  busqueda: string
  tipo: TipoProveedor | ''
  estado: EstadoActivoFiltro
  page: number
  pageSize: number
  total: number
}) {
  const hayFiltro = Boolean(busqueda || tipo) || estado !== 'activos'

  const columns: Column<Row>[] = [
    { key: 'nombre', label: 'Nombre' },
    {
      key: 'tipo',
      label: 'Tipo',
      render: (r) => (
        <span className="font-mono text-xs uppercase">{r.tipo}</span>
      ),
    },
    {
      key: 'telefono',
      label: 'Teléfono',
      render: (r) =>
        r.wa ? (
          <a
            href={r.wa}
            target="_blank"
            rel="noopener noreferrer"
            className="text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
          >
            {r.telefono} · WhatsApp
          </a>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'dias_rotacion',
      label: 'Rotación',
      align: 'right',
      render: (r) =>
        r.dias_rotacion != null ? `${r.dias_rotacion} días` : <span className="text-muted">—</span>,
    },
    {
      key: 'activo',
      label: 'Estado',
      render: (r) => (
        <Badge variant={r.activo ? 'success' : 'neutral'}>
          {r.activo ? 'Activo' : 'Inactivo'}
        </Badge>
      ),
    },
    {
      key: 'acciones',
      label: '',
      align: 'right',
      render: (r) => (
        <Link
          href={`/proveedores/${r.id_proveedor}`}
          className="-mx-2 rounded-[4px] px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          Ver
        </Link>
      ),
    },
  ]

  return (
    <div className="space-y-3">
      <Card padding="lg" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-2">
          <Field htmlFor="filtro-q" label="Buscar">
            <BusquedaUrl
              valor={busqueda}
              placeholder="Buscar por nombre, CUIT o teléfono"
              paramPagina="page"
            />
          </Field>
        </div>
        <SelectUrl
          id="filtro-tipo"
          param="tipo"
          valor={tipo}
          valorPorDefecto=""
          label="Tipo"
          paramPagina="page"
          opciones={[
            { value: '', label: 'Todos' },
            ...tiposPermitidos.map((t) => ({ value: t, label: TIPOS_LABEL[t] })),
          ]}
        />
        <SelectUrl
          id="filtro-estado"
          param="estado"
          valor={estado}
          valorPorDefecto="activos"
          label="Estado"
          paramPagina="page"
          opciones={OPCIONES_ESTADO_ACTIVO}
        />
      </Card>

      <TableFrame>
        <Table
          columns={columns}
          data={rows}
          getRowId={(r) => r.id_proveedor}
          emptyState={
            hayFiltro
              ? 'Ningún proveedor coincide con el filtro.'
              : 'No hay proveedores activos. Agregá uno para poder registrar ingresos.'
          }
        />
      </TableFrame>

      <PaginacionUrl page={page} pageSize={pageSize} total={total} param="page" />
    </div>
  )
}
