'use client'

import type { FilaPrevisualizacionPrecio } from '@/lib/dal/precios/proyeccion'
import { formatearMoneda } from '@/lib/utils/moneda'

export function ListaCambiosPrecio({
  cambios,
  primerosPrecios = [],
  tieneNuevosProductos = false,
}: {
  cambios: FilaPrevisualizacionPrecio[]
  primerosPrecios?: FilaPrevisualizacionPrecio[]
  tieneNuevosProductos?: boolean
}) {
  if (cambios.length === 0 && primerosPrecios.length === 0 && !tieneNuevosProductos) {
    return null
  }

  return (
    <div className="space-y-2 rounded-md border border-border bg-card-2 p-3 text-sm">
      {cambios.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted">Precios que cambian</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
            {cambios.map((c) => (
              <li key={c.id_producto} className="flex items-center justify-between gap-3">
                <span className="truncate">{c.nombre}</span>
                <span className="shrink-0 tabular-nums">
                  {c.precio_anterior != null ? formatearMoneda(c.precio_anterior) : '—'} →{' '}
                  <strong>{c.precio_nuevo != null ? formatearMoneda(c.precio_nuevo) : '—'}</strong>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {primerosPrecios.length > 0 && (
        <div className="space-y-1.5 border-t border-border pt-2">
          <p className="text-xs font-medium text-muted">Primer precio (se sella al confirmar)</p>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-xs">
            {primerosPrecios.map((c) => (
              <li key={c.id_producto} className="flex items-center justify-between gap-3">
                <span className="truncate">{c.nombre}</span>
                <span className="shrink-0 font-medium tabular-nums">
                  {c.precio_nuevo != null ? formatearMoneda(c.precio_nuevo) : '—'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {tieneNuevosProductos && (
        <p className="text-xs text-muted">
          Los productos nuevos reciben su primer precio si alguna regla los alcanza.
        </p>
      )}
    </div>
  )
}
