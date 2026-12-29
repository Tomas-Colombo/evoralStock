'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { useFiltrosUrl, useValorSincronizado } from '@/components/filtros/useFiltrosUrl'
import { BuscadorCatalogo } from '@/components/inventario/BuscadorCatalogo'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import type { ProductoBuscadorItem } from '@/lib/dal/inventario/producto'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { agruparPorCategoria } from '@/lib/precios/dominio/agrupar'
import {
  opcionesFiltroControlPermitidas,
  type FiltroControlPrecios,
} from '@/lib/precios/dominio/motivo-precio'
import type { CategoriaRow } from '@/lib/types/inventario'
import type { ControlPreciosRow, ResumenAplicarPreciosFiltrados } from '@/lib/types/precios'
import {
  aplicarPreciosFiltradosAction,
  recalcularBatchAction,
  recalcularPrecioAction,
  resumenAplicarPreciosFiltradosAction,
} from '../../_actions/reglas'
import { AplicarTodosDialog } from './AplicarTodosDialog'
import { ControlDePreciosTabla } from './ControlDePreciosTabla'
import { RevaluarUsdDialog } from './RevaluarUsdDialog'

export type CantidadUsdProp = number | { revaluables: number; omitidas: number } | null

export function ControlDePreciosView({
  rows,
  total,
  pagina,
  pageSize = 50,
  catalogo = [],
  categorias = [],
  reglasVigentes = [],
  q = '',
  idProductoResuelto = null,
  filtro = 'pendientes',
  idCategoria = '',
  idRegla = '',
  canRevaluar = false,
  cantidadUsd = 0,
  puedeVerCostos,
  puedeVerMargenes = true,
  puedeAplicar = false,
  regla,
  aviso,
  volverHref = '/precios/control',
}: {
  rows: ControlPreciosRow[]
  total: number
  pagina: number
  pageSize?: number
  catalogo?: ProductoBuscadorItem[]
  categorias?: CategoriaRow[]
  reglasVigentes?: Array<{ id_regla: string; nombre: string }>
  q?: string
  idProductoResuelto?: string | null
  filtro?: FiltroControlPrecios
  idCategoria?: string
  idRegla?: string
  canRevaluar?: boolean
  cantidadUsd?: CantidadUsdProp
  puedeVerCostos: boolean
  puedeVerMargenes?: boolean
  puedeAplicar?: boolean
  regla?: { id: string; nombre: string }
  aviso?: string
  volverHref?: string
}) {
  const router = useRouter()
  const toast = useToast()
  const { aplicar, pendiente: navegando } = useFiltrosUrl({ paramPagina: 'pagina', scroll: false })
  const [texto, setTexto] = useValorSincronizado(q)

  const filterKey = `${pagina}:${q}:${filtro}:${idCategoria}:${idRegla}`
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey)
  const [prevRows, setPrevRows] = useState(rows)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  if (filterKey !== prevFilterKey) {
    setPrevFilterKey(filterKey)
    setPrevRows(rows)
    setSelected(new Set())
  } else if (rows !== prevRows) {
    setPrevRows(rows)
    const visibles = new Set(rows.map((r) => r.id_producto))
    setSelected((prev) => {
      const filtrados = new Set([...prev].filter((id) => visibles.has(id)))
      return filtrados.size === prev.size ? prev : filtrados
    })
  }

  const [pending, start] = useTransition()
  const [confirmRevaluarOpen, setConfirmRevaluarOpen] = useState(false)
  const [resultadoRevaluacion, setResultadoRevaluacion] = useState<{
    revaluados: number
    sin_cambios: number
    omitidos_sin_original: number
  } | null>(null)

  const [aplicarOpen, setAplicarOpen] = useState(false)
  const [resumen, setResumen] = useState<ResumenAplicarPreciosFiltrados | null>(null)
  const [resumenLoading, setResumenLoading] = useState(false)
  const [resumenError, setResumenError] = useState<string | null>(null)
  const [applyingTodos, setApplyingTodos] = useState(false)

  const grupos = useMemo(() => agruparPorCategoria(rows), [rows])

  const filtroOpciones = useMemo(
    () =>
      opcionesFiltroControlPermitidas({ puedeVerCostos, puedeVerMargenes }).map((o) => ({
        value: o.value,
        label: o.label,
      })),
    [puedeVerCostos, puedeVerMargenes],
  )

  const categoriaOpciones = useMemo(
    () => [
      { value: '', label: 'Todas las categorías' },
      ...categorias.map((c) => ({ value: c.id_categoria, label: c.nombre })),
    ],
    [categorias],
  )

  const reglaOpciones = useMemo(
    () => [
      { value: '', label: 'Todas las reglas' },
      ...reglasVigentes.map((r) => ({ value: r.id_regla, label: r.nombre })),
    ],
    [reglasVigentes],
  )

  function buscar(valor: string) {
    const limpio = valor.trim()
    setTexto(limpio)
    aplicar({ q: limpio || null })
  }

  function limpiarFiltros() {
    setTexto('')
    aplicar({ q: null, filtro: null, categoria: null, regla: null })
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAllVisible() {
    setSelected(new Set(rows.map((r) => r.id_producto)))
  }

  function clearSelection() {
    setSelected(new Set())
  }

  function recalcularUno(id: string) {
    start(async () => {
      const res = await recalcularPrecioAction(id)
      if (!res.ok) return toast.error('No se pudo recalcular', mensajeDeError(res.reason))
      toast.success('Precio actualizado')
      router.refresh()
    })
  }

  function recalcularSeleccion() {
    const ids = Array.from(selected)
    if (ids.length === 0) return toast.error('Seleccioná al menos uno')
    const seleccionados = rows.filter((r) => selected.has(r.id_producto))
    const sinCosto = puedeVerCostos ? seleccionados.filter((r) => r.costo_vigente == null).length : 0
    const sinRegla = puedeVerMargenes
      ? seleccionados.filter((r) => r.costo_vigente != null && r.id_regla_margen_resuelta == null).length
      : 0

    start(async () => {
      const res = await recalcularBatchAction(ids)
      if (!res.ok) return toast.error('No se pudo recalcular', mensajeDeError(res.reason))
      const map = res.data!.resultados
      const okCount = seleccionados.filter(
        (r) =>
          (!puedeVerCostos || r.costo_vigente != null) &&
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
      toast.success(`Actualizados ${okCount} / ${ids.length}`, motivos.length > 0 ? `${motivos.join(', ')}.` : undefined)
      clearSelection()
      router.refresh()
    })
  }

  function payloadFiltro() {
    return {
      q: idProductoResuelto ? undefined : q || undefined,
      idProducto: idProductoResuelto ?? null,
      idCategoria: idCategoria || null,
      idRegla: idRegla || null,
      filtro,
    }
  }

  async function cargarResumenAplicar() {
    setResumenLoading(true)
    setResumenError(null)
    const res = await resumenAplicarPreciosFiltradosAction(payloadFiltro())
    setResumenLoading(false)
    if (!res.ok) {
      setResumen(null)
      setResumenError(res.reason)
      return
    }
    setResumen(res.data!)
  }

  function abrirAplicarATodos() {
    setAplicarOpen(true)
    void cargarResumenAplicar()
  }

  async function confirmarAplicarATodos() {
    if (!resumen || applyingTodos) return
    setApplyingTodos(true)
    const res = await aplicarPreciosFiltradosAction({
      ...payloadFiltro(),
      huella: resumen.huella,
    })
    setApplyingTodos(false)

    if (!res.ok) {
      if (res.reason === 'precios-cambiaron') {
        toast.error('Los precios cambiaron', mensajeDeError(res.reason))
        await cargarResumenAplicar()
        return
      }
      toast.error('No se pudo aplicar', mensajeDeError(res.reason))
      return
    }

    const actualizados = resumen.suben + resumen.bajan + resumen.primer_precio
    const sinCambio = resumen.sin_cambio_regla_o_costo
    const detalle =
      sinCambio > 0
        ? `${sinCambio} ${sinCambio === 1 ? 'quedó' : 'quedaron'} igual por no tener regla o costo.`
        : undefined

    setAplicarOpen(false)
    setResumen(null)
    clearSelection()
    toast.success(
      `${actualizados} ${actualizados === 1 ? 'producto actualizado' : 'productos actualizados'}`,
      detalle,
    )
    router.refresh()
  }

  const sinPermisoCostosUsd = canRevaluar && (!puedeVerCostos || cantidadUsd == null)
  const mostrarAplicarATodos = Boolean(puedeAplicar && total > 0 && !aviso)
  const hayFiltrosActivos = Boolean(q || idCategoria || idRegla || filtro !== 'pendientes')

  return (
    <div className="space-y-4">
      {aviso && (
        <div className="rounded-lg border border-border bg-card p-4 text-sm text-muted">
          {aviso}
        </div>
      )}

      {regla && (
        <div className="rounded-lg border border-border bg-card p-4 text-sm font-medium">
          Productos de la regla {regla.nombre}
        </div>
      )}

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

      <div className="space-y-3">
        <BuscadorCatalogo
          id="control-buscador"
          hint="Nombre, SKU, categoría o QR. Un QR o la cámara muestran ese producto."
          catalogo={catalogo}
          value={texto}
          onChange={setTexto}
          onFiltrar={buscar}
          onCodigo={buscar}
          disabled={navegando || pending}
        >
          <SelectUrl
            id="control-filtro"
            param="filtro"
            valor={filtro}
            valorPorDefecto={regla ? 'todos' : 'pendientes'}
            opciones={filtroOpciones}
            ariaLabel="Estado de precio"
            className="w-auto"
            paramPagina="pagina"
            scroll={false}
          />
          <SelectUrl
            id="control-categoria"
            param="categoria"
            valor={idCategoria}
            valorPorDefecto=""
            opciones={categoriaOpciones}
            ariaLabel="Categoría"
            className="w-auto"
            paramPagina="pagina"
            scroll={false}
          />
          {puedeVerMargenes && (
            <SelectUrl
              id="control-regla"
              param="regla"
              valor={idRegla}
              valorPorDefecto=""
              opciones={reglaOpciones}
              ariaLabel="Regla de margen"
              className="w-auto max-w-64"
              paramPagina="pagina"
              scroll={false}
            />
          )}
        </BuscadorCatalogo>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm text-muted">
            {total} {total === 1 ? 'producto' : 'productos'}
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
                  ? 'Actualizar por el dólar (sin permiso de costos)'
                  : 'Actualizar por el dólar'}
              </Button>
            )}
            {mostrarAplicarATodos && (
              <Button onClick={abrirAplicarATodos} disabled={pending}>
                Aplicar a todos
              </Button>
            )}
            <span className="text-sm text-muted">{selected.size} seleccionados</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={selectAllVisible}
              disabled={rows.length === 0}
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
      </div>

      <ControlDePreciosTabla
        grupos={grupos}
        total={total}
        pagina={pagina}
        pageSize={pageSize}
        selected={selected}
        puedeVerCostos={puedeVerCostos}
        puedeVerMargenes={puedeVerMargenes}
        pending={pending}
        hayFiltrosActivos={hayFiltrosActivos}
        volverHref={volverHref}
        onToggleSelected={toggleSelected}
        onRecalcularUno={recalcularUno}
        onLimpiarFiltros={limpiarFiltros}
      />

      <AplicarTodosDialog
        open={aplicarOpen}
        resumen={resumen}
        loading={resumenLoading}
        error={resumenError}
        applying={applyingTodos}
        onRetry={() => void cargarResumenAplicar()}
        onConfirm={() => void confirmarAplicarATodos()}
        onCancel={() => setAplicarOpen(false)}
      />

      <RevaluarUsdDialog
        open={confirmRevaluarOpen}
        onClose={() => setConfirmRevaluarOpen(false)}
        onSuccess={(data) => {
          setResultadoRevaluacion(data)
          toast.success('Revaluación completada', `${data.revaluados} productos revaluados`)
          router.refresh()
        }}
      />
    </div>
  )
}
