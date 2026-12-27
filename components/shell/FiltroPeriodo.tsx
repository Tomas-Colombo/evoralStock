'use client'

import { useEffect, useRef } from 'react'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import { useFiltrosUrl, useValorSincronizado } from '@/components/filtros/useFiltrosUrl'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DatePicker'
import { Field } from '@/components/ui/Field'
import {
  anioActual,
  hoyRango,
  mesActual,
  mesAnterior,
  type RangoFechas,
} from '@/lib/fechas'

type Preset = 'hoy' | 'mes' | 'mesAnterior' | 'anio'

const PRESETS: Array<{ id: Preset; label: string; rango: () => RangoFechas }> = [
  { id: 'hoy', label: 'Hoy', rango: hoyRango },
  { id: 'mes', label: 'Este mes', rango: mesActual },
  { id: 'mesAnterior', label: 'Mes anterior', rango: mesAnterior },
  { id: 'anio', label: 'Este año', rango: anioActual },
]

/** Desplegable extra que acompaña al período (canal, proveedor, estado…). */
export interface FiltroExtra {
  /** Nombre del query param. Un valor vacío no se manda. */
  param: string
  label: string
  value: string
  options: Array<{ value: string; label: string }>
  /** Si se elige este valor, se borra el param de la URL. */
  valorPorDefecto?: string
  /** Clase de ancho de Tailwind (estática, para que el JIT la vea). */
  ancho?: string
}

/**
 * Filtro de período compartido (franja `PageBand` y portal revendedor):
 * Desde / Hasta, desplegables opcionales y presets. Sin botón "Aplicar": cada
 * cambio filtra solo. Las fechas esperan un momento porque el input nativo
 * dispara un cambio por cada dígito del año (0002, 0020, 0202, 2026) y serían
 * cuatro navegaciones.
 *
 * Todo vive en la URL (`?desde=&hasta=` + los params de los extras, días
 * calendario inclusivos) para que el filtro sea compartible y sobreviva a un
 * refresh; el server re-consulta con esos valores.
 *
 * Los presets se calculan en el cliente a propósito: el rango tiene que salir
 * de la zona horaria del USUARIO, no de la del server. Todo el cálculo pasa
 * por `lib/fechas`, que evita el corrimiento de día de `toISOString()`.
 */
export function FiltroPeriodo({
  ariaLabel,
  idPrefix,
  desde,
  hasta,
  extras = [],
  paramPagina,
}: RangoFechas & {
  ariaLabel: string
  /** Prefijo de los ids de los controles (únicos por page). */
  idPrefix: string
  extras?: FiltroExtra[]
  paramPagina?: string | readonly string[]
}) {
  const { aplicar: aplicarUrl, pendiente } = useFiltrosUrl({ paramPagina })
  const [d, setD] = useValorSincronizado(desde)
  const [h, setH] = useValorSincronizado(hasta)

  // Un extremo vacío es un rango abierto, no uno invertido.
  const rangoInvertido = Boolean(d && h) && d > h
  const timerFecha = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerFecha.current) clearTimeout(timerFecha.current)
    }
  }, [])

  function aplicarFechas(nd: string, nh: string) {
    if (timerFecha.current) clearTimeout(timerFecha.current)
    // Una fecha vacía no se manda: si se borra un extremo, el filtro queda
    // abierto de ese lado y la page aplica su default.
    aplicarUrl({
      desde: nd || null,
      hasta: nh || null,
    })
  }

  function cambiarFecha(nd: string, nh: string) {
    setD(nd)
    setH(nh)
    if (timerFecha.current) clearTimeout(timerFecha.current)
    if (nd && nh && nd > nh) return
    timerFecha.current = setTimeout(() => aplicarFechas(nd, nh), 600)
  }

  function aplicarPreset(preset: Preset) {
    const { desde: nd, hasta: nh } = PRESETS.find((p) => p.id === preset)!.rango()
    setD(nd)
    setH(nh)
    aplicarFechas(nd, nh)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!rangoInvertido) aplicarFechas(d, h)
      }}
      // En el celular, grilla de dos columnas: en la fila suelta los campos
      // quedaban de anchos distintos y los presets caían corridos.
      className="grid w-full grid-cols-2 items-start gap-3 sm:flex sm:flex-wrap sm:items-end lg:w-auto"
      aria-label={ariaLabel}
    >
      <div className="min-w-0 sm:w-40">
        <Field
          htmlFor={`${idPrefix}-desde`}
          label="Desde"
          error={rangoInvertido ? 'Posterior a "Hasta"' : undefined}
        >
          {/* No se deshabilitan mientras está pendiente para no perder el foco al tipear. */}
          <DatePicker
            id={`${idPrefix}-desde`}
            value={d}
            max={h}
            invalid={rangoInvertido}
            onChange={(v) => cambiarFecha(v, h)}
          />
        </Field>
      </div>
      <div className="min-w-0 sm:w-40">
        <Field htmlFor={`${idPrefix}-hasta`} label="Hasta">
          <DatePicker
            id={`${idPrefix}-hasta`}
            value={h}
            min={d}
            onChange={(v) => cambiarFecha(d, v)}
          />
        </Field>
      </div>

      {extras.map((x, i) => (
        <div
          key={x.param}
          // El último sin compañero ocupa la fila entera.
          className={`min-w-0 max-w-full max-sm:w-full! ${
            i === extras.length - 1 && extras.length % 2 === 1 ? 'max-sm:col-span-2' : ''
          } ${x.ancho ?? 'w-40'}`}
        >
          <SelectUrl
            id={`${idPrefix}-${x.param}`}
            param={x.param}
            valor={x.value}
            opciones={x.options}
            valorPorDefecto={x.valorPorDefecto}
            label={x.label}
            paramPagina={paramPagina}
          />
        </div>
      ))}

      <div className="col-span-2 flex flex-wrap items-center gap-2 sm:ml-auto">
        <div className="grid w-full grid-cols-4 rounded-md border border-control-line p-[3px] sm:flex sm:w-auto">
        {PRESETS.map((p) => (
          <Button
            key={p.id}
            type="button"
            variant="ghost"
            size="sm"
            className="whitespace-nowrap max-sm:min-h-10 max-sm:px-1"
            onClick={() => aplicarPreset(p.id)}
            disabled={pendiente}
          >
            {p.label}
          </Button>
        ))}
        </div>
        {pendiente && <span className="text-xs text-muted max-sm:sr-only" role="status">Filtrando…</span>}
      </div>
    </form>
  )
}
