'use client'

import type { TipoRegla, TipoValorRegla } from '@/lib/types/precios'
import { formatearMoneda, formatearPorcentaje } from '@/lib/utils/moneda'

export function VistaPreviaRegla({
  tipoRegla,
  tipoValor,
  costo,
  precioActual,
  precioResultante,
}: {
  tipoRegla: TipoRegla
  tipoValor?: TipoValorRegla
  costo: number | null
  precioActual: number | null
  precioResultante: number | null
}) {
  return (
    <div className="space-y-2 rounded-md border border-border bg-card-2 p-3 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        {costo != null && (
          <div>
            <dt className="text-xs text-muted">Costo vigente</dt>
            <dd className="tabular-nums">{formatearMoneda(costo)}</dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-muted">Precio actual</dt>
          <dd className="tabular-nums">
            {precioActual != null ? formatearMoneda(precioActual) : 'Sin precio'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Con esta regla queda en</dt>
          <dd className="font-medium tabular-nums">
            {precioResultante != null ? formatearMoneda(precioResultante) : '—'}
          </dd>
        </div>
        {tipoRegla === 'margen' && costo != null && costo > 0 && precioResultante != null && (
          <div>
            <dt className="text-xs text-muted">Ganancia</dt>
            <dd className="tabular-nums">
              {formatearMoneda(precioResultante - costo)} (
              {formatearPorcentaje(((precioResultante - costo) / costo) * 100)} sobre costo)
            </dd>
          </div>
        )}
      </dl>
      {tipoRegla === 'margen' && costo == null && tipoValor !== 'precio_fijo' && (
        <p className="text-xs text-muted">
          Este producto no tiene costo vigente a la vista: no se puede calcular cuánto va a quedar.
        </p>
      )}
    </div>
  )
}
