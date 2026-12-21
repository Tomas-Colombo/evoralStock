'use client'

import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Table, type Column } from '@/components/ui/Table'
import { Badge } from '@/components/ui/Badge'
import { EmptyState } from '@/components/ui/EmptyState'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { construirLibroExcel } from '@/lib/export/excel'
import { descargarExcel } from '@/lib/export/descargarExcel'
import { aFechaLocal } from '@/lib/fechas'
import type {
  PanelRevendedoraRow,
} from '@/lib/types/revendedoras'
import { RevendedorasFiltrosBar } from './RevendedorasFiltrosBar'
import { TableFrame } from '@/components/ui/TableParts'

interface RevendedorasPanelViewProps {
  data: PanelRevendedoraRow[]
  total: number
  canAsignar: boolean
  canDevolver: boolean
  canLiquidar: boolean
  filtros: {
    desde?: string
    hasta?: string
    estado: 'todos' | 'activa' | 'inactiva'
    cuenta: 'todos' | 'con_saldo' | 'atrasada'
    q?: string
    orden: string
    page: number
  }
}

export function RevendedorasPanelView({
  data,
  total,
  canAsignar,
  canDevolver,
  canLiquidar,
  filtros,
}: RevendedorasPanelViewProps) {
  const router = useRouter()

  async function exportarExcel() {
    const subtitulo =
      filtros.desde && filtros.hasta ? `${filtros.desde} al ${filtros.hasta}` : undefined

    const filas = data.map((r) => ({
      revendedora: `${r.nombre} ${r.apellido}`,
      email: r.email ?? null,
      telefono: r.telefono ?? null,
      estado: r.activo ? 'Activa' : 'Baja',
      cuenta:
        r.estado_cuenta === 'al_dia'
          ? 'Al día'
          : r.estado_cuenta === 'con_saldo'
          ? 'Con saldo'
          : 'Atrasada',
      items_en_poder: r.items_en_poder,
      monto_en_poder: r.monto_en_poder,
      vendido_periodo: r.vendido_periodo,
      comision_liquidada: r.comision_liquidada,
      comision_estimada: r.comision_estimada,
      adeudado: r.adeudado > 0 ? -r.adeudado : r.adeudado,
      fecha_ultima_venta: r.fecha_ultima_venta ?? null,
    }))

    const libro = await construirLibroExcel({
      titulo: 'Panel de revendedores',
      subtitulo,
      hojas: [
        {
          nombre: 'Revendedores',
          columnas: [
            { clave: 'revendedora', titulo: 'Revendedor', tipo: 'texto' },
            { clave: 'email', titulo: 'Email', tipo: 'texto' },
            { clave: 'telefono', titulo: 'Teléfono', tipo: 'texto' },
            { clave: 'estado', titulo: 'Estado', tipo: 'texto' },
            { clave: 'cuenta', titulo: 'Cuenta', tipo: 'texto' },
            { clave: 'items_en_poder', titulo: 'Piezas en poder', tipo: 'numero' },
            { clave: 'monto_en_poder', titulo: 'Valor en poder', tipo: 'moneda' },
            { clave: 'vendido_periodo', titulo: 'Vendido período', tipo: 'moneda' },
            { clave: 'comision_liquidada', titulo: 'Comisión liquidada', tipo: 'moneda' },
            { clave: 'comision_estimada', titulo: 'Comisión estimada', tipo: 'moneda' },
            { clave: 'adeudado', titulo: 'Adeudado al local', tipo: 'moneda' },
            { clave: 'fecha_ultima_venta', titulo: 'Última venta', tipo: 'fecha' },
          ],
          filas,
        },
      ],
    })

    const hoy = aFechaLocal(new Date())
    descargarExcel(`panel-revendedoras-${hoy}.xlsx`, libro)
  }

  const columns: Column<PanelRevendedoraRow>[] = [
    {
      key: 'nombre',
      label: 'Revendedor',
      render: (r) => (
        <div>
          <Link
            href={`/revendedores/${r.id_revendedora}`}
            className="font-medium text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
          >
            {r.nombre} {r.apellido}
          </Link>
          {r.email && <div className="text-xs text-muted">{r.email}</div>}
        </div>
      ),
    },
    {
      key: 'activo',
      label: 'Estado',
      render: (r) => (
        <Badge variant={r.activo ? 'success' : 'neutral'}>
          {r.activo ? 'Activa' : 'Baja'}
        </Badge>
      ),
    },
    {
      key: 'estado_cuenta',
      label: 'Cuenta',
      render: (r) => {
        const variant =
          r.estado_cuenta === 'al_dia'
            ? 'success'
            : r.estado_cuenta === 'con_saldo'
            ? 'warning'
            : 'danger'
        const label =
          r.estado_cuenta === 'al_dia'
            ? 'Al día'
            : r.estado_cuenta === 'con_saldo'
            ? 'Con saldo'
            : 'Atrasada'
        return <Badge variant={variant}>{label}</Badge>
      },
    },
    {
      key: 'items_en_poder',
      label: 'En su poder',
      render: (r) => (
        <div>
          <span className="font-medium">{r.items_en_poder} u.</span>
          <div className="text-xs text-muted">
            $ {Number(r.monto_en_poder).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
          </div>
        </div>
      ),
    },
    {
      key: 'vendido_periodo',
      label: 'Vendido',
      render: (r) => (
        <span className="font-mono">
          $ {Number(r.vendido_periodo).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
        </span>
      ),
    },
    {
      key: 'comision',
      label: 'Comisión',
      render: (r) => (
        <div className="text-xs space-y-0.5">
          <div>
            <span className="text-muted">Liq: </span>
            <span className="font-mono">
              $ {Number(r.comision_liquidada).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
            </span>
          </div>
          <div>
            <span className="text-muted">Est: </span>
            <span className="font-mono">
              $ {Number(r.comision_estimada).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
            </span>
          </div>
        </div>
      ),
    },
    {
      key: 'adeudado',
      label: 'Adeudado',
      render: (r) => (
        <span className={`font-mono font-medium ${r.adeudado > 0 ? 'text-danger' : 'text-text'}`}>
          $ {Number(r.adeudado).toLocaleString('es-AR', { maximumFractionDigits: 0 })}
        </span>
      ),
    },
    {
      key: 'fecha_ultima_venta',
      label: 'Última venta',
      render: (r) => (
        <span className="text-sm text-muted">
          {r.fecha_ultima_venta ? new Date(r.fecha_ultima_venta).toLocaleDateString('es-AR') : '—'}
        </span>
      ),
    },
  ]

  // Devolver, asignar y liquidar son lo que más se hace en el módulo: van en
  // la fila para no pasar por el perfil y sus pestañas. Juntos en una sola
  // columna (en columnas separadas quedaban desparramados); Devolver va
  // primero para que su hueco invisible (cuando no hay mercadería) quede a
  // la izquierda y no entre medio, evitando que las filas se desalineen.
  const acciones = [
    {
      clave: 'devolver',
      label: 'Devolver',
      permitido: canDevolver,
      aplica: (r: PanelRevendedoraRow) => r.items_en_poder > 0,
      href: (r: PanelRevendedoraRow) => `/revendedores/${r.id_revendedora}/devolucion`,
      clase: 'border-border text-ink hover:bg-card-2',
    },
    {
      clave: 'asignar',
      label: 'Asignar',
      permitido: canAsignar,
      // Solo activas: los SPs de consignación y liquidación rechazan una
      // revendedora dada de baja.
      aplica: (r: PanelRevendedoraRow) => r.activo,
      href: (r: PanelRevendedoraRow) => `/revendedores/${r.id_revendedora}/consignaciones/nueva`,
      clase: 'bg-block text-block-ink border-transparent',
    },
    {
      clave: 'liquidar',
      label: 'Liquidar',
      permitido: canLiquidar,
      // Si no tiene ventas pendientes, la pantalla de liquidación lo dice.
      aplica: (r: PanelRevendedoraRow) => r.activo,
      href: (r: PanelRevendedoraRow) => `/revendedores/${r.id_revendedora}/liquidaciones/nueva`,
      clase: 'border-border text-ink hover:bg-card-2',
    },
  ].filter((a) => a.permitido)

  if (acciones.length > 0) {
    columns.push({
      key: 'acciones',
      label: '',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          {acciones.map((a) => {
            const clase = `whitespace-nowrap rounded-md border px-3 py-1.5 text-xs font-semibold ${a.clase}`
            return a.aplica(r) ? (
              <Link key={a.clave} href={a.href(r)} className={clase}>
                {a.label}
              </Link>
            ) : (
              <span key={a.clave} aria-hidden="true" className={`${clase} invisible`}>
                {a.label}
              </span>
            )
          })}
        </div>
      ),
    })
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Barra de filtros unificada: es la tarjeta que sube sobre la banda. */}
      <RevendedorasFiltrosBar
        filtros={filtros}
        onExportar={exportarExcel}
        exportarDisabled={data.length === 0}
      />

      {/* Tabla de Resultados */}
      {data.length === 0 ? (
        <EmptyState
          title="No hay revendedores para los filtros seleccionados"
          description="Probá ajustando la búsqueda o los filtros aplicados."
          cta={{
            label: 'Limpiar filtros',
            onClick: () => router.push('/revendedores'),
          }}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <TableFrame>
            <Table
              columns={columns}
              data={data}
              getRowId={(r) => r.id_revendedora}
            />
          </TableFrame>

          <PaginacionUrl
            page={filtros.page}
            pageSize={25}
            total={total}
            param="page"
          />
        </div>
      )}
    </div>
  )
}
