'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition, type ReactNode } from 'react'
import { PaginacionUrl } from '@/components/filtros/PaginacionUrl'
import { useFiltrosUrl, useValorSincronizado } from '@/components/filtros/useFiltrosUrl'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { BuscadorProductos, type SugerenciaProducto } from '@/components/inventario/BuscadorProductos'
import { EscanearCodigoButton } from '@/components/inventario/EscanearCodigoButton'
import { Table, type Column } from '@/components/ui/Table'
import { OPCIONES_FILTRO_STOCK, type FiltroStock } from '@/lib/inventario/dominio/filtro-stock'
import { rankearProductos } from '@/lib/inventario/dominio/producto-match'
import type { EstadoActivoFiltro } from '@/lib/utils/estadoActivo'
import type { ProductoBuscadorItem } from '@/lib/dal/inventario/producto'
import type { CategoriaRow, ProductoSinCosto } from '@/lib/types/inventario'
import type { StockPorTenenciaRow } from '@/lib/types/revendedoras'
import { EditarProductoModal } from './EditarProductoModal'
import { Select } from '@/components/ui/Select'

export function ProductosTableClient({
  rows,
  catalogo,
  categorias,
  initialSearch,
  initialCategoria,
  initialEstado = 'activos',
  initialStock = '',
  page,
  pageSize,
  total,
  tenenciaStock,
  initialTenencia,
  puedeCrearIngreso = true,
  puedeCorregirCosto = false,
}: {
  rows: ProductoSinCosto[]
  /** Catálogo liviano (id/nombre/sku) que alimenta las sugerencias en vivo. */
  catalogo: ProductoBuscadorItem[]
  categorias: CategoriaRow[]
  initialSearch: string
  initialCategoria: string
  initialEstado?: EstadoActivoFiltro
  initialStock?: FiltroStock
  page: number
  pageSize: number
  total: number
  /** Ruta a la que se sincronizan los filtros. La home de inventario reusa
   *  esta tabla, así que el listado vive en `/inventario`, no en `/inventario/productos`. */
  basePath?: string
  /** Stock por tenencia para mostrar columna y filtro (condicionado a módulo revendedoras). */
  tenenciaStock?: Record<string, StockPorTenenciaRow> | null
  initialTenencia?: string
  puedeCrearIngreso?: boolean
  puedeCorregirCosto?: boolean
}) {
  const router = useRouter()
  const { aplicar: aplicarUrl, pendiente: pendienteUrl } = useFiltrosUrl({ paramPagina: 'page' })
  const [q, setQ] = useValorSincronizado(initialSearch)
  const [cat, setCat] = useValorSincronizado(initialCategoria)
  const [tenencia, setTenencia] = useValorSincronizado(initialTenencia ?? '')
  const [estado, setEstado] = useValorSincronizado<EstadoActivoFiltro>(initialEstado)
  const [stock, setStock] = useValorSincronizado<FiltroStock>(initialStock)
  const [pending, startTransition] = useTransition()
  const [editing, setEditing] = useState<ProductoSinCosto | null>(null)
  const cargando = pending || pendienteUrl

  // Sugerencias por nombre o SKU (mismo criterio rankeado que ventas y reglas).
  const sugerencias = useMemo<SugerenciaProducto[]>(() => {
    return rankearProductos(catalogo, q).map((p) => ({
      id: p.id_producto,
      nombre: p.nombre,
      sku: p.sku,
    }))
  }, [catalogo, q])

  const displayedRows = useMemo(() => {
    if (!tenenciaStock || !tenencia) return rows
    if (tenencia === 'central') {
      return rows.filter((r) => r.stock_disponible > 0)
    }
    if (tenencia === 'revendedoras') {
      return rows.filter((r) => (tenenciaStock[r.id_producto]?.en_revendedoras ?? 0) > 0)
    }
    return rows
  }, [rows, tenenciaStock, tenencia])

  // Cambiar filtros vuelve a la página 1 (useFiltrosUrl limpia `page`).
  function applyFilters(
    nextQ = q,
    nextCat = cat,
    nextTenencia = tenencia,
    nextEstado = estado,
    nextStock = stock,
  ) {
    aplicarUrl({
      q: nextQ.trim() || null,
      cat: nextCat || null,
      tenencia: tenenciaStock && nextTenencia ? nextTenencia : null,
      estado: nextEstado === 'activos' ? null : nextEstado,
      stock: nextStock || null,
    })
  }

  const columns: Column<ProductoSinCosto>[] = [
    {
      key: 'nombre',
      label: 'Producto',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-ink">{r.nombre}</span>
          {!r.activo && <Badge variant="neutral">De baja</Badge>}
        </div>
      ),
    },
    {
      key: 'sku',
      label: 'SKU',
      render: (r) => (r.sku ? <span className="font-mono text-xs text-muted">{r.sku}</span> : <span className="text-dim">—</span>),
    },
    {
      key: 'categoria',
      label: 'Categoría',
      render: (r) => r.categoria?.nombre ?? <span className="text-dim">—</span>,
    },
    {
      key: 'precio_venta',
      label: 'Precio de venta',
      align: 'right',
      render: (r) =>
        r.precio_venta != null ? (
          <span className="font-mono">
            $ {r.precio_venta.toLocaleString('es-AR', { maximumFractionDigits: 0 })}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: 'stock_disponible',
      label: 'Stock / Mín.',
      align: 'right',
      render: (r) => {
        const tieneMinimo = r.stock_minimo > 0
        const bajo = tieneMinimo && r.stock_disponible < r.stock_minimo
        return (
          <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
            <span className={`whitespace-nowrap font-mono ${bajo ? 'text-warn-ink' : ''}`}>
              {tieneMinimo
                ? `${r.stock_disponible} / ${r.stock_minimo}`
                : r.stock_disponible}
            </span>
            {bajo && (
              <Badge variant="warning">
                <span className="whitespace-nowrap">Bajo</span>
              </Badge>
            )}
            {r.stock_antiguo != null && r.dias_en_stock != null && (
              <span className="w-full whitespace-nowrap text-xs text-muted">
                {r.stock_antiguo} de {r.stock_disponible} · hasta{' '}
                {r.dias_en_stock.toLocaleString('es-AR')} días
              </span>
            )}
          </div>
        )
      },
    },
    ...(tenenciaStock
      ? [
          {
            key: 'tenencia',
            label: 'Tenencia',
            align: 'right' as const,
            render: (r: ProductoSinCosto) => {
              const t = tenenciaStock[r.id_producto]
              const enRev = t ? t.en_revendedoras : 0
              return (
                <div className="flex flex-col items-end text-xs">
                  <span className="font-mono text-muted">Central: {r.stock_disponible}</span>
                  {enRev > 0 && (
                    <span className="font-mono font-semibold text-ink">
                      En rev.: {enRev}
                    </span>
                  )}
                </div>
              )
            },
          },
        ]
      : []),
    {
      key: 'acciones',
      label: '',
      align: 'right',
      render: (r) => (
        <div className="-mr-2 flex items-center justify-end gap-0.5 whitespace-nowrap">
          <Link
            href={`/inventario/productos/${r.id_producto}/ficha`}
            className="rounded-[4px] px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
          >
            Ver
          </Link>
          {puedeCrearIngreso && r.activo && (
            <Link
              href={`/inventario/ingresos/nuevo?producto=${r.id_producto}`}
              className="rounded-[4px] px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
              title="Cargar un ingreso prellenado con este producto"
            >
              Restock
            </Link>
          )}
          <Button
            variant="ghost"
            size="sm"
            type="button"
            onClick={() => setEditing(r)}
          >
            Editar
          </Button>
        </div>
      ),
    },
  ]

  // Chips de lo que ya está aplicado (la URL), no de lo que se está tipeando:
  // así el chip nunca miente sobre lo que muestra la tabla.
  const categoriaActiva = initialCategoria
    ? categorias.find((c) => c.id_categoria === initialCategoria)?.nombre ?? null
    : null
  const tenenciaActiva =
    tenenciaStock && initialTenencia
      ? initialTenencia === 'central'
        ? 'Stock central'
        : initialTenencia === 'revendedoras'
          ? 'En revendedores'
          : null
      : null
  const estadoActivo =
    initialEstado === 'baja' ? 'De baja' : initialEstado === 'todos' ? 'Todos' : null
  const stockActivo = initialStock
    ? OPCIONES_FILTRO_STOCK.find((o) => o.value === initialStock)?.label
    : null
  const hayFiltros = Boolean(
    initialSearch || categoriaActiva || tenenciaActiva || estadoActivo || stockActivo,
  )

  function limpiarFiltros() {
    setQ('')
    setCat('')
    setTenencia('')
    setEstado('activos')
    setStock('')
    applyFilters('', '', '', 'activos', '')
  }

  // Elegir una sugerencia filtra la tabla a ese producto.
  function elegirSugerencia(s: SugerenciaProducto) {
    setQ(s.nombre)
    applyFilters(s.nombre)
  }

  // Texto libre sin sugerencia: delega la resolución a /inventario/buscar
  // (QR exacto de unidad, EAN-13, SKU o nombre).
  function buscarLibre(texto: string) {
    const valor = texto.trim()
    if (!valor) return
    startTransition(() => {
      router.push(`/inventario/buscar/${encodeURIComponent(valor)}`)
    })
  }

  return (
    <div className="space-y-3">
      {/* Buscador con sugerencias en vivo (nombre/SKU/QR), igual que el carrito
          de venta. Sincronizamos con la URL solo al enviar/elegir, para no
          golpear el server en cada tecla. */}
      <BuscadorProductos
        id="inv-buscador"
        label="Buscar producto"
        hint="Nombre, SKU o QR. Enter filtra; un QR o la cámara abren la ficha."
        placeholder="Buscar por nombre, SKU o QR"
        value={q}
        onChange={setQ}
        sugerencias={sugerencias}
        onElegir={elegirSugerencia}
        onSubmit={buscarLibre}
        disabled={cargando}
        actions={
          <>
            <EscanearCodigoButton onCodigo={buscarLibre} disabled={cargando} />
            <Select
              value={cat}
              onChange={(e) => {
                setCat(e.target.value)
                applyFilters(q, e.target.value)
              }}
              className="w-auto"
            >
              <option value="">Todas las categorías</option>
              {categorias.map((c) => (
                <option key={c.id_categoria} value={c.id_categoria}>
                  {c.nombre}
                </option>
              ))}
            </Select>
            {tenenciaStock && (
              <Select
                value={tenencia}
                onChange={(e) => {
                  setTenencia(e.target.value)
                  applyFilters(q, cat, e.target.value)
                }}
                className="w-auto"
              >
                <option value="">Todas las tenencias</option>
                <option value="central">Stock central</option>
                <option value="revendedoras">En revendedores</option>
              </Select>
            )}
            <Select
              aria-label="Estado"
              value={estado}
              onChange={(e) => {
                const next = e.target.value as EstadoActivoFiltro
                setEstado(next)
                applyFilters(q, cat, tenencia, next)
              }}
              className="w-auto"
            >
              <option value="activos">Activos</option>
              <option value="baja">De baja</option>
              <option value="todos">Todos</option>
            </Select>
            <Select
              aria-label="Stock y precio"
              value={stock}
              onChange={(e) => {
                const next = e.target.value as FiltroStock
                setStock(next)
                applyFilters(q, cat, tenencia, estado, next)
              }}
              className="w-auto"
            >
              {OPCIONES_FILTRO_STOCK.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
            <Button variant="neutral" onClick={() => applyFilters()} className="shrink-0">
              Aplicar
            </Button>
          </>
        }
      />

      {hayFiltros && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="eyebrow text-muted">Filtrando</span>
          {initialSearch && <FiltroChip>“{initialSearch}”</FiltroChip>}
          {categoriaActiva && <FiltroChip>{categoriaActiva}</FiltroChip>}
          {tenenciaActiva && <FiltroChip>{tenenciaActiva}</FiltroChip>}
          {estadoActivo && <FiltroChip>{estadoActivo}</FiltroChip>}
          {stockActivo && <FiltroChip>{stockActivo}</FiltroChip>}
          <Button
            variant="bare"
            type="button"
            onClick={limpiarFiltros}
            disabled={cargando}
            className="rounded-[4px] px-2 py-1 font-medium text-muted underline decoration-line-2 underline-offset-2 transition-colors hover:text-ink hover:decoration-ink"
          >
            Limpiar filtros
          </Button>
        </div>
      )}

      <div
        className={`overflow-x-auto rounded-lg border border-line bg-panel shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-opacity ${
          cargando ? 'opacity-70' : ''
        }`}
      >
        <Table
          columns={columns}
          data={displayedRows}
          loading={cargando}
          getRowId={(r) => r.id_producto}
          emptyState="Sin productos que coincidan con los filtros"
        />
      </div>

      <PaginacionUrl
        param="page"
        page={page}
        pageSize={pageSize}
        total={total}
      />

      <EditarProductoModal
        open={editing !== null}
        producto={editing}
        categorias={categorias}
        puedeCorregirCosto={puedeCorregirCosto}
        onClose={() => setEditing(null)}
      />
    </div>
  )
}

function FiltroChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex max-w-[16rem] items-center truncate rounded-full border border-line-2 bg-panel px-2.5 py-0.5 text-xs text-ink">
      {children}
    </span>
  )
}
