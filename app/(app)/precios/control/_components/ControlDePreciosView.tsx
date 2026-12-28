'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { FilterBar } from '@/components/ui/FilterBar'
import { useToast } from '@/components/ui/Toast'
import type { ProductoConPrecioStatus } from '@/lib/types/precios'
import { aplicarReglaAction, recalcularBatchAction, recalcularPrecioAction } from '../../_actions/reglas'
import { revaluarCostosUsdAction } from '../../cotizacion/actions'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { TableFrame, DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import { Checkbox } from '@/components/ui/Checkbox'
import { Select } from '@/components/ui/Select'
import { agruparPorCategoria } from '@/lib/precios/dominio/agrupar'

type Filter = 'todos' | 'desactualizados' | 'sin-precio' | 'sin-regla' | 'regla-no-aplicada'

/**
 * El precio de venta no es el que da hoy su regla de margen. Es lo que sigue
 * pendiente después de crear una regla y cerrar sin aplicar; necesita costo y
 * margen visibles porque compara contra `precio_proyectado`.
 */
const reglaNoAplicada = (r: ProductoConPrecioStatus) =>
  r.precio_proyectado != null && r.precio_venta !== r.precio_proyectado

export type CantidadUsdProp = number | { revaluables: number; omitidas: number } | null

export function ControlDePreciosView({
  initial,
  canRevaluar = false,
  cantidadUsd = 0,
  puedeVerCostos,
  puedeVerMargenes = true,
  puedeAplicar = false,
  regla,
  aviso,
  filtroInicial,
  nombresRegla = {},
}: {
  initial: ProductoConPrecioStatus[]
  canRevaluar?: boolean
  cantidadUsd?: CantidadUsdProp
  puedeVerCostos: boolean
  puedeVerMargenes?: boolean
  puedeAplicar?: boolean
  regla?: { id: string; nombre: string }
  aviso?: string
  /** Llega de "Ver detalle" en el cuadro de impacto de una regla. */
  filtroInicial?: 'regla-no-aplicada'
  /** id → nombre de las reglas vigentes, para el selector de regla pendiente. */
  nombresRegla?: Record<string, string>
}) {
  const router = useRouter()
  const toast = useToast()
  const [rows, setRows] = useState(initial)
  const [prevInitial, setPrevInitial] = useState(initial)

  if (initial !== prevInitial) {
    setPrevInitial(initial)
    setRows(initial)
  }

  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>(
    filtroInicial ?? (regla ? 'todos' : 'desactualizados'),
  )
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [reglaPendiente, setReglaPendiente] = useState('')
  const [pending, start] = useTransition()
  const [confirmRevaluarOpen, setConfirmRevaluarOpen] = useState(false)
  const [resultadoRevaluacion, setResultadoRevaluacion] = useState<{
    revaluados: number
    sin_cambios: number
    omitidos_sin_original: number
  } | null>(null)

  // Reglas con productos sin aplicar, para revisarlas de a una. Con ?regla= ya
  // se ve una sola y el selector sobra.
  const reglasPendientes = useMemo(() => {
    if (regla) return []
    const cuenta = new Map<string, number>()
    for (const r of rows) {
      if (!reglaNoAplicada(r) || !r.id_regla_margen_resuelta) continue
      cuenta.set(r.id_regla_margen_resuelta, (cuenta.get(r.id_regla_margen_resuelta) ?? 0) + 1)
    }
    return [...cuenta]
      .map(([id, productos]) => ({ id, nombre: nombresRegla[id] ?? 'Regla sin nombre', productos }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
  }, [rows, regla, nombresRegla])
  // Si la elegida ya no tiene pendientes (se aplicó), vuelve a "todas" sin un efecto.
  const reglaPendienteEfectiva = reglasPendientes.some((r) => r.id === reglaPendiente)
    ? reglaPendiente
    : ''

  const filtered = useMemo(() => {
    const qLower = q.trim().toLowerCase()
    return rows.filter((r) => {
      if (filter === 'desactualizados' && !r.precio_venta_desactualizado) return false
      if (filter === 'sin-precio' && r.precio_venta != null) return false
      if (filter === 'sin-regla' && r.id_regla_margen_resuelta != null) return false
      if (filter === 'regla-no-aplicada') {
        if (!reglaNoAplicada(r)) return false
        if (reglaPendienteEfectiva && r.id_regla_margen_resuelta !== reglaPendienteEfectiva) return false
      }
      if (qLower) {
        const hay = `${r.nombre} ${r.sku ?? ''} ${r.categoria_nombre ?? ''}`.toLowerCase()
        if (!hay.includes(qLower)) return false
      }
      return true
    })
  }, [rows, q, filter, reglaPendienteEfectiva])

  const grupos = useMemo(() => agruparPorCategoria(filtered), [filtered])

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAllVisible() {
    setSelected(new Set(filtered.map((r) => r.id_producto)))
  }

  function clearSelection() {
    setSelected(new Set())
  }

  function recalcularUno(id: string) {
    const fila = rows.find((r) => r.id_producto === id)
    const sinCosto = puedeVerCostos && fila?.costo_vigente == null
    start(async () => {
      const res = await recalcularPrecioAction(id)
      if (!res.ok) return toast.error('No se pudo recalcular', mensajeDeError(res.reason))
      toast.success('Precio actualizado')
      setRows((rs) =>
        rs.map((r) =>
          r.id_producto === id
            ? {
                ...r,
                precio_venta: res.data?.precio ?? null,
                precio_venta_desactualizado: sinCosto ? r.precio_venta_desactualizado : false,
                precio_venta_resuelto_at: sinCosto ? r.precio_venta_resuelto_at : new Date().toISOString(),
              }
            : r,
        ),
      )
      router.refresh()
    })
  }

  function recalcularSeleccion() {
    const ids = Array.from(selected)
    if (ids.length === 0) return toast.error('Seleccioná al menos uno')
    const seleccionados = rows.filter((r) => selected.has(r.id_producto))
    const sinCostoIds = new Set(
      puedeVerCostos ? seleccionados.filter((r) => r.costo_vigente == null).map((r) => r.id_producto) : [],
    )
    const sinRegla = puedeVerMargenes
      ? seleccionados.filter((r) => !sinCostoIds.has(r.id_producto) && r.id_regla_margen_resuelta == null).length
      : 0
    const sinCosto = sinCostoIds.size
    start(async () => {
      const res = await recalcularBatchAction(ids)
      if (!res.ok) return toast.error('No se pudo recalcular', mensajeDeError(res.reason))
      const map = res.data!.resultados
      const okCount = seleccionados.filter(
        (r) =>
          !sinCostoIds.has(r.id_producto) &&
          (!puedeVerMargenes || r.id_regla_margen_resuelta != null) &&
          map[r.id_producto] != null,
      ).length
      const motivos: string[] = []
      if (sinRegla > 0) {
        motivos.push(`${sinRegla} ${sinRegla === 1 ? 'quedó' : 'quedaron'} igual por no tener regla`)
      }
      if (sinCosto > 0) {
        motivos.push(`${sinCosto} ${sinCosto === 1 ? 'quedó' : 'quedaron'} igual por no tener costo`)
      }
      const aviso = motivos.length > 0 ? `${motivos.join(', ')}.` : undefined
      toast.success(`Actualizados ${okCount} / ${ids.length}`, aviso)
      setRows((rs) =>
        rs.map((r) =>
          map[r.id_producto] !== undefined
            ? {
                ...r,
                precio_venta: map[r.id_producto],
                precio_venta_desactualizado: sinCostoIds.has(r.id_producto)
                  ? r.precio_venta_desactualizado
                  : false,
                precio_venta_resuelto_at: sinCostoIds.has(r.id_producto)
                  ? r.precio_venta_resuelto_at
                  : new Date().toISOString(),
              }
            : r,
        ),
      )
      clearSelection()
      router.refresh()
    })
  }

  function ejecutarRevaluacion() {
    setConfirmRevaluarOpen(false)
    start(async () => {
      const res = await revaluarCostosUsdAction({})
      if (!res.ok) return toast.error('No se pudo revaluar', mensajeDeError(res.reason))
      setResultadoRevaluacion(res.data!)
      toast.success('Revaluación completada', `${res.data!.revaluados} productos revaluados`)
      router.refresh()
    })
  }

  function handleAplicarATodos() {
    if (!regla || pending) return
    start(async () => {
      const res = await aplicarReglaAction(regla.id)
      if (!res.ok) {
        toast.error('No se pudo aplicar', mensajeDeError(res.reason))
        return
      }
      const count = res.data?.recalculados ?? 0
      toast.success(`${count} ${count === 1 ? 'producto recalculado' : 'productos recalculados'}`)
      router.refresh()
    })
  }

  const fmt = (n: number | null) =>
    n == null ? '—' : `$ ${n.toLocaleString('es-AR', { maximumFractionDigits: 0 })}`

  const sinPermisoCostosUsd = canRevaluar && (!puedeVerCostos || cantidadUsd == null)
  const revaluables = typeof cantidadUsd === 'number' ? cantidadUsd : (cantidadUsd?.revaluables ?? 0)
  const omitidas = typeof cantidadUsd === 'object' && cantidadUsd !== null ? (cantidadUsd.omitidas ?? 0) : 0
  const confirmDesc = sinPermisoCostosUsd
    ? 'No tenés permiso para ver costos, así que no podés consultar ni revaluar los costos en USD.'
    : omitidas > 0
      ? `Esta acción revalúa los costos en dólares al tipo de cambio oficial vigente y marca los precios de venta como desactualizados. Afecta a ${revaluables} producto(s) con costo en USD (${omitidas} omitido(s) por no tener costo original en USD registrado).`
      : `Esta acción revalúa los costos en dólares al tipo de cambio oficial vigente y marca los precios de venta como desactualizados. Afecta a ${revaluables} producto(s) con costo en USD.`

  const mostrarAplicarATodos = Boolean(regla && puedeAplicar && rows.length > 0)

  return (
    <div className="space-y-4">
      {/* Aviso arriba si viene de page.tsx */}
      {aviso && (
        <div className="rounded-lg border border-border bg-card p-4 text-sm text-muted">
          {aviso}
        </div>
      )}

      {/* Título contextual si está filtrado por regla */}
      {regla && (
        <div className="rounded-lg border border-border bg-card p-4 text-sm font-medium">
          Productos de la regla {regla.nombre}
        </div>
      )}

      {/* Banner de resultado de revaluación */}
      {resultadoRevaluacion && (
        <div className="rounded-lg border border-border bg-card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Resultado de la revaluación de costos USD</h3>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setResultadoRevaluacion(null)}
              aria-label="Cerrar resultado"
            >
              ✕
            </Button>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <div>
              <span className="text-muted">Revaluados: </span>
              <span className="font-semibold text-success">{resultadoRevaluacion.revaluados}</span>
            </div>
            <div>
              <span className="text-muted">Sin cambios: </span>
              <span className="font-semibold">{resultadoRevaluacion.sin_cambios}</span>
            </div>
            <div>
              <span className="text-muted">Omitidos: </span>
              <span
                className={`font-semibold ${
                  resultadoRevaluacion.omitidos_sin_original > 0 ? 'text-alerta-ink' : ''
                }`}
              >
                {resultadoRevaluacion.omitidos_sin_original}
              </span>
            </div>
          </div>
          {resultadoRevaluacion.omitidos_sin_original > 0 && (
            <p className="text-xs text-muted">
              Los productos omitidos corresponden a costos cargados en USD antes de este cambio y
              que no se pueden revaluar automáticamente al no contar con su costo original registrado.
            </p>
          )}
        </div>
      )}

      {/* Filtros y acciones */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1">
            <FilterBar
              value={q}
              onChange={setQ}
              placeholder="Buscar por nombre, SKU o categoría"
            />
          </div>
          <Select
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
            aria-label="Estado de precio"
            className="w-auto"
          >
            <option value="todos">Todos</option>
            <option value="desactualizados">Solo desactualizados</option>
            <option value="sin-precio">Sin precio de venta</option>
            {puedeVerMargenes && <option value="sin-regla">Sin regla de margen</option>}
            {puedeVerMargenes && puedeVerCostos && (
              <option value="regla-no-aplicada">Regla no aplicada</option>
            )}
          </Select>
          {filter === 'regla-no-aplicada' && reglasPendientes.length > 0 && (
            <Select
              value={reglaPendienteEfectiva}
              onChange={(e) => setReglaPendiente(e.target.value)}
              aria-label="Regla pendiente"
              className="w-auto"
            >
              <option value="">Todas las reglas</option>
              {reglasPendientes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nombre} ({r.productos})
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canRevaluar && (
            <Button
              variant="secondary"
              onClick={() => setConfirmRevaluarOpen(true)}
              disabled={pending || sinPermisoCostosUsd}
              title={sinPermisoCostosUsd ? 'Requiere permiso para ver costos' : undefined}
            >
              {sinPermisoCostosUsd
                ? 'Revaluar USD (sin permiso de costos)'
                : 'Revaluar costos USD al dólar vigente'}
            </Button>
          )}
          {mostrarAplicarATodos && (
            <Button onClick={handleAplicarATodos} disabled={pending}>
              {pending ? 'Aplicando…' : 'Aplicar a todos'}
            </Button>
          )}
          <span className="text-sm text-muted">{selected.size} seleccionados</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={selectAllVisible}
            disabled={filtered.length === 0}
          >
            Seleccionar visibles
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={clearSelection}
            disabled={selected.size === 0}
          >
            Limpiar
          </Button>
          <Button onClick={recalcularSeleccion} disabled={pending || selected.size === 0}>
            {pending ? 'Recalculando…' : `Recalcular ${selected.size}`}
          </Button>
        </div>
      </div>

      {grupos.length === 0 ? (
        <TableFrame>
          <DataTable>
            <ControlTableHead puedeVerCostos={puedeVerCostos} puedeVerMargenes={puedeVerMargenes} />
            <TBody>
              <Tr>
                <Td
                  align="center"
                  colSpan={10 - (puedeVerCostos ? 0 : 1) - (puedeVerMargenes ? 0 : 3)}
                  className="px-3 py-6 text-muted"
                >
                  Nada para mostrar con los filtros actuales.
                </Td>
              </Tr>
            </TBody>
          </DataTable>
        </TableFrame>
      ) : (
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
                    {grupo.filas.map((r) => {
                      const desactualizado = r.precio_venta_desactualizado
                      const sinPrecio = r.precio_venta == null
                      return (
                        <Tr
                          key={r.id_producto}
                          className={selected.has(r.id_producto) ? 'bg-line/60' : ''}
                        >
                          <Td className="px-3 py-3">
                            <Checkbox
                              aria-label={`Seleccionar ${r.nombre}`}
                              checked={selected.has(r.id_producto)}
                              onChange={() => toggleSelected(r.id_producto)}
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
                                r.regla_margen_nombre ?? <span className="text-muted">—</span>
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
                          <Td className="px-3 py-3">
                            {sinPrecio ? (
                              <Badge variant="danger">Sin precio</Badge>
                            ) : desactualizado ? (
                              <Badge variant="warning">Desactualizado</Badge>
                            ) : (
                              <Badge variant="success">OK</Badge>
                            )}
                          </Td>
                          <Td align="right" className="px-3 py-3">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => recalcularUno(r.id_producto)}
                              disabled={pending || r.costo_vigente == null}
                            >
                              Recalcular
                            </Button>
                          </Td>
                        </Tr>
                      )
                    })}
                  </TBody>
                </DataTable>
              </TableFrame>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={confirmRevaluarOpen}
        title="¿Revaluar costos en USD al dólar vigente?"
        description={confirmDesc}
        confirmLabel="Revaluar costos"
        cancelLabel="Cancelar"
        onConfirm={ejecutarRevaluacion}
        onCancel={() => setConfirmRevaluarOpen(false)}
      />
    </div>
  )
}

function ControlTableHead({
  puedeVerCostos,
  puedeVerMargenes,
}: {
  puedeVerCostos: boolean
  puedeVerMargenes: boolean
}) {
  return (
    <THead>
      <Th className="px-3 py-3 w-8"></Th>
      <Th className="px-3 py-3">Producto</Th>
      <Th className="px-3 py-3">Categoría</Th>
      {puedeVerMargenes && <Th className="px-3 py-3">Regla margen</Th>}
      {puedeVerCostos && <Th align="right" className="px-3 py-3">Costo</Th>}
      <Th align="right" className="px-3 py-3">Precio actual</Th>
      {puedeVerMargenes && <Th align="right" className="px-3 py-3">Precio proyectado</Th>}
      {puedeVerMargenes && <Th align="right" className="px-3 py-3">Δ%</Th>}
      <Th className="px-3 py-3">Estado</Th>
      <Th className="px-3 py-3"></Th>
    </THead>
  )
}
