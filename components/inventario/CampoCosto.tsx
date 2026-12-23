'use client'

import { NumberInput } from '@/components/ui/NumberInput'
import { convertirUsdEnArsSeguro } from '@/lib/cotizacion/convertir'
import {
  convertirCosto,
  costoUnitarioDeLinea,
  type ModoCosto,
} from '@/lib/inventario/dominio/costo-linea'

const MODOS: { valor: ModoCosto; texto: string }[] = [
  { valor: 'unitario', texto: 'Unitario' },
  { valor: 'total', texto: 'Total' },
]

/**
 * Costo de una línea de ingreso, cargado por unidad o por el total de la línea.
 * El caller guarda lo tipeado (`costo`) y el modo; el unitario que se envía al
 * servidor sale de `costoUnitarioDeLinea`.
 */
export function CampoCosto({
  id,
  modo,
  costo,
  cantidad,
  moneda = 'ARS',
  cotizacion,
  disabled,
  onCostoChange,
  onModoChange,
}: {
  id?: string
  modo: ModoCosto
  costo: string
  cantidad: string
  moneda?: 'ARS' | 'USD'
  /** Cotización del dólar, para mostrar el equivalente en pesos. */
  cotizacion?: number | null
  disabled?: boolean
  onCostoChange: (costo: string) => void
  /** Recibe el costo ya convertido al modo nuevo. */
  onModoChange: (modo: ModoCosto, costo: string) => void
}) {
  const simbolo = moneda === 'USD' ? 'USD' : '$'
  const fmt = (n: number) => n.toLocaleString('es-AR', { maximumFractionDigits: 2 })
  const importe = Number(costo || 0)
  const unidades = Number(cantidad || 0)

  const equivalencia =
    importe > 0 && unidades > 1
      ? modo === 'total'
        ? `${simbolo} ${fmt(Number(costoUnitarioDeLinea(modo, costo, cantidad)))} c/u`
        : `Total ${simbolo} ${fmt(importe * unidades)}`
      : null
  const estimadoArs =
    moneda === 'USD' ? convertirUsdEnArsSeguro(importe, cotizacion) : null

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div
        role="group"
        aria-label="Forma de cargar el costo"
        className="inline-flex shrink-0 overflow-hidden rounded-md border border-border text-xs"
      >
        {MODOS.map((m) => (
          <button
            key={m.valor}
            type="button"
            aria-pressed={modo === m.valor}
            disabled={disabled}
            onClick={() => {
              if (m.valor !== modo) onModoChange(m.valor, convertirCosto(modo, m.valor, costo, cantidad))
            }}
            className={`px-2 py-1.5 font-medium transition-colors ${
              modo === m.valor ? 'bg-block text-block-ink' : 'text-muted hover:bg-card'
            }`}
          >
            {m.texto}
          </button>
        ))}
      </div>
      <span className="text-xs text-muted">{simbolo}</span>
      <div className="w-28">
        <NumberInput
          id={id}
          thousands
          value={costo}
          onChange={(e) => onCostoChange(e.target.value)}
          disabled={disabled}
          aria-label={modo === 'total' ? 'Costo total' : 'Costo unitario'}
          className="text-right"
        />
      </div>
      {equivalencia && <span className="text-xs text-muted">{equivalencia}</span>}
      {estimadoArs != null && (
        <span className="text-xs text-muted">
          ≈ ${estimadoArs.toLocaleString('es-AR', { maximumFractionDigits: 2 })} ARS
        </span>
      )}
    </div>
  )
}
