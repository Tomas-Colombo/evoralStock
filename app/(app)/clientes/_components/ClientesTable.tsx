'use client'

import Link from 'next/link'
import { useState } from 'react'
import { BajaReactivarButton } from '@/components/acciones/BajaReactivarButton'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { Field } from '@/components/ui/Field'
import { BusquedaUrl } from '@/components/filtros/BusquedaUrl'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { Table, type Column } from '@/components/ui/Table'
import { waMeLink } from '@/lib/utils/waMeLink'
import { OPCIONES_ESTADO_ACTIVO, type EstadoActivoFiltro } from '@/lib/utils/estadoActivo'
import {
  ORDEN_CLIENTES_LABEL,
  type ClienteRow,
  type OrdenClientes,
} from '@/lib/types/clientes'
import { toggleClienteActivoAction } from '../actions'
import { EditarClienteModal } from './EditarClienteModal'
import { TableFrame } from '@/components/ui/TableParts'

export function ClientesTable({
  rows,
  initialSearch,
  orden,
  estado,
  page,
  pageSize,
  total,
}: {
  rows: ClienteRow[]
  initialSearch: string
  orden: OrdenClientes
  estado: EstadoActivoFiltro
  page: number
  pageSize: number
  total: number
}) {
  const [editando, setEditando] = useState<ClienteRow | null>(null)

  const columns: Column<ClienteRow>[] = [
    // Apellido y nombre son dos entradas al mismo cliente: el ojo cae en una u
    // otra según cómo lo esté buscando, y obligarlo a apuntar siempre a la
    // misma columna es fricción sin motivo.
    {
      key: 'apellido',
      label: 'Apellido',
      render: (c) =>
        c.apellido ? (
          <Link
            href={`/clientes/${c.id_cliente}`}
            className="font-medium hover:underline"
          >
            {c.apellido}
          </Link>
        ) : (
          // Los clientes anteriores a 00058 tienen todo el nombre en `nombre`.
          // No es un dato faltante por descuido: nunca se pidió por separado.
          <span className="text-muted" title="Cargado antes de separar el apellido">
            —
          </span>
        ),
    },
    {
      key: 'nombre',
      label: 'Nombre',
      render: (c) => (
        <Link href={`/clientes/${c.id_cliente}`} className="hover:underline">
          {c.nombre}
        </Link>
      ),
    },
    {
      key: 'contacto',
      label: 'Contacto',
      render: (c) => {
        const wa = waMeLink(c.telefono)
        return (
          <div className="text-xs">
            {wa ? (
              <a
                href={wa}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
              >
                {c.telefono} · WhatsApp
              </a>
            ) : (
              (c.telefono ?? <span className="text-muted">—</span>)
            )}
            {c.email && <div className="text-muted">{c.email}</div>}
          </div>
        )
      },
    },
    {
      key: 'estado',
      label: 'Estado',
      render: (c) => (
        <Badge variant={c.activo ? 'success' : 'neutral'}>
          {c.activo ? 'Activo' : 'De baja'}
        </Badge>
      ),
    },
    {
      // Una acción por columna: "Dar de baja" y "Reactivar" no miden lo mismo y
      // en una celda compartida corrían el botón Editar de fila en fila.
      key: 'editar',
      label: '',
      align: 'right',
      render: (c) => (
        <Button size="sm" variant="ghost" onClick={() => setEditando(c)}>
          Editar
        </Button>
      ),
    },
    {
      key: 'activo-toggle',
      label: '',
      align: 'right',
      render: (c) => (
        <BajaReactivarButton
          activo={c.activo}
          onCambiar={(activo) => toggleClienteActivoAction({ id: c.id_cliente, activo })}
          confirmarBaja={{
            title: '¿Dar de baja el cliente?',
            description:
              'Deja de aparecer en ventas y reservas nuevas, conserva su historial y se puede reactivar desde el filtro "De baja".',
          }}
          toastBaja="Cliente dado de baja"
          toastReactivar="Cliente reactivado"
        />
      ),
    },
  ]

  return (
    <div className="space-y-3">
      {/* Misma tarjeta de filtros que Revendedor: sube sobre la banda. */}
      <Card padding="lg" className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-2">
          <Field htmlFor="filtro-q" label="Buscar">
            <BusquedaUrl
              valor={initialSearch}
              placeholder="Buscar por nombre, apellido, email o teléfono"
              paramPagina="page"
            />
          </Field>
        </div>
        <SelectUrl
          id="filtro-estado"
          param="estado"
          valor={estado}
          valorPorDefecto="activos"
          label="Estado"
          paramPagina="page"
          opciones={OPCIONES_ESTADO_ACTIVO}
        />
        <SelectUrl
          id="filtro-orden"
          param="orden"
          valor={orden}
          valorPorDefecto="apellido_asc"
          label="Ordenar por"
          paramPagina="page"
          opciones={(Object.keys(ORDEN_CLIENTES_LABEL) as OrdenClientes[]).map((o) => ({
            value: o,
            label: ORDEN_CLIENTES_LABEL[o],
          }))}
        />
      </Card>

      <TableFrame>
        <Table
          columns={columns}
          data={rows}
          getRowId={(c) => c.id_cliente}
          emptyState="Sin resultados."
        />
      </TableFrame>

      <PaginacionUrl
        page={page}
        pageSize={pageSize}
        total={total}
        param="page"
      />

      <EditarClienteModal
        cliente={editando}
        open={editando !== null}
        onClose={() => setEditando(null)}
      />

      {orden !== 'nombre_asc' && rows.some((c) => !c.apellido) && (
        <p className="text-xs text-muted">
          Los clientes sin apellido quedan al final: se cargaron con el nombre
          completo en un solo campo. Editalos para separarlo.
        </p>
      )}
    </div>
  )
}
