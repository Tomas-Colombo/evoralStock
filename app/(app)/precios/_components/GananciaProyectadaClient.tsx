'use client'

import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { useFiltrosUrl, useValorSincronizado } from '@/components/filtros/useFiltrosUrl'
import { BuscadorCatalogo } from '@/components/inventario/BuscadorCatalogo'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Table, type Column } from '@/components/ui/Table'
import { TableFrame } from '@/components/ui/TableParts'
import type { ProductoBuscadorItem } from '@/lib/dal/inventario/producto'
import { OPCIONES_FILTRO_PRECIO, type FiltroPrecio } from '@/lib/precios/dominio/filtro-precio'
import type { CategoriaRow } from '@/lib/types/inventario'
import type { GananciaPorProductoRow } from '@/lib/types/reportes'
import { ReglaLink } from './ReglaLink'

export function GananciaProyectadaClient({
  rows,
  catalogo,
  categorias,
  initialSearch,
  initialCategoria,
  initialPrecio,
  page,
  pageSize,
  total,
  volverHref,
}: {
  rows: GananciaPorProductoRow[]
  catalogo: ProductoBuscadorItem[]
  categorias: CategoriaRow[]
  initialSearch: string
  initialCategoria: string
  initialPrecio: FiltroPrecio
  page: number
  pageSize: number
  total: number
  /** Esta vista con sus filtros, para volver desde la regla. */
  volverHref: string
}) {
  const { aplicar, pendiente } = useFiltrosUrl({ paramPagina: 'gpage', scroll: false })
  const [texto, setTexto] = useValorSincronizado(initialSearch)
  const hayFiltros = Boolean(initialSearch || initialCategoria || initialPrecio)

  function buscar(valor: string) {
    const limpio = valor.trim()
    setTexto(limpio)
    aplicar({ gq: limpio || null })
  }

  function limpiar() {
    setTexto('')
    aplicar({ gq: null, gcat: null, gprecio: null })
  }

  const fmtMoney = (n: number | null) =>
    n == null ? '—' : `$ ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`

  const columns: Column<GananciaPorProductoRow>[] = [
    {
      key: 'nombre',
      label: 'Producto',
      render: (r) => (
        <div>
          <div className="font-medium">{r.nombre}</div>
          {r.sku && <div className="text-xs font-mono text-muted">{r.sku}</div>}
        </div>
      ),
    },
    {
      key: 'categoria',
      label: 'Categoría',
      render: (r) => r.categoria_nombre ?? <span className="text-muted">—</span>,
    },
    {
      key: 'costo',
      label: 'Costo',
      align: 'right',
      render: (r) => <span className="font-mono text-muted">{fmtMoney(r.costo_vigente)}</span>,
    },
    {
      key: 'precio',
      label: 'Precio venta',
      align: 'right',
      render: (r) => (
        <div className="flex flex-col items-end gap-1">
          <span className="font-mono">{fmtMoney(r.precio_venta)}</span>
          {(r.pendiente ?? r.precio_venta_desactualizado) && <Badge variant="warning">Pendiente</Badge>}
        </div>
      ),
    },
    {
      key: 'ganancia',
      label: 'Ganancia u.',
      align: 'right',
      render: (r) => <span className="font-mono">{fmtMoney(r.ganancia_unitaria)}</span>,
    },
    {
      key: 'regla',
      label: 'Regla',
      align: 'right',
      render: (r) => {
        if (r.id_regla_aplicada == null || r.numero_regla == null) {
          return <span className="text-muted">—</span>
        }
        if (r.regla_de_baja) {
          return (
            <div className="whitespace-nowrap">
              <span className="font-mono">{r.numero_regla}</span>
              <div className="text-xs text-muted">dada de baja</div>
            </div>
          )
        }
        return (
          <span className="font-mono">
            <ReglaLink idRegla={r.id_regla_aplicada} from={volverHref}>
              {r.numero_regla}
            </ReglaLink>
          </span>
        )
      },
    },
    {
      key: 'margen',
      label: 'Margen',
      align: 'right',
      render: (r) => (
        <span className="font-mono">
          {r.margen_pct != null ? `${r.margen_pct}%` : '—'}
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-3">
      <BuscadorCatalogo
        id="precios-buscador"
        hint="Nombre, SKU o QR. Un QR o la cámara muestran ese producto en la tabla."
        catalogo={catalogo}
        value={texto}
        onChange={setTexto}
        onFiltrar={buscar}
        onCodigo={buscar}
        disabled={pendiente}
      >
        <SelectUrl
          id="ganancia-categoria"
          param="gcat"
          valor={initialCategoria}
          ariaLabel="Categoría"
          paramPagina="gpage"
          scroll={false}
          className="w-auto"
          opciones={[
            { value: '', label: 'Todas las categorías' },
            ...categorias.map((c) => ({ value: c.id_categoria, label: c.nombre })),
          ]}
        />
        <SelectUrl
          id="ganancia-precio"
          param="gprecio"
          valor={initialPrecio}
          ariaLabel="Estado del precio"
          paramPagina="gpage"
          scroll={false}
          className="w-auto"
          opciones={[...OPCIONES_FILTRO_PRECIO]}
        />
      </BuscadorCatalogo>

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <span className="font-mono tabular-nums">
          {total.toLocaleString('es-AR')} {total === 1 ? 'resultado' : 'resultados'}
        </span>
        {hayFiltros && (
          <Button type="button" variant="ghost" size="sm" onClick={limpiar} disabled={pendiente}>
            Limpiar filtros
          </Button>
        )}
      </div>

      <TableFrame>
        <Table
          columns={columns}
          data={rows}
          getRowId={(r) => r.id_producto}
          emptyState={
            hayFiltros ? 'Sin productos que coincidan con los filtros' : 'Todavía no hay productos activos'
          }
        />
      </TableFrame>

      <PaginacionUrl
        page={page}
        pageSize={pageSize}
        total={total}
        param="gpage"
      />
    </div>
  )
}
