'use client'

import { Button } from '@/components/ui/Button'
import {
  esBorradorTallePendiente,
  type BorradorTalle,
  type LineaTalle,
} from '@/lib/inventario/dominio/talles'
import { StockTalleLoader } from './StockTalleLoader'

/** Mensaje de bloqueo cuando alguna línea tiene un talle a medio cargar. */
export function mensajeTallePendiente(
  filas: ReadonlyArray<{
    nombre: string
    talles: LineaTalle[]
    cantidad: string
    borradorTalle?: BorradorTalle | null
  }>,
): string | null {
  const fila = filas.find((f) =>
    esBorradorTallePendiente(f.borradorTalle ?? null, f.talles, Number(f.cantidad || 0)),
  )
  if (!fila) return null
  if (filas.length > 1 && fila.nombre.trim()) {
    return `En "${fila.nombre.trim()}" tenés un talle sin agregar. Tocá "Agregar" o "Descartar".`
  }
  return 'Tenés un talle sin agregar. Tocá "Agregar" o "Descartar".'
}

/**
 * Bloque colapsable de talles para líneas de ingreso / importación de remito.
 * Impide cerrar («Listo») mientras haya un talle a medio cargar sin agregar.
 */
export function LineaTallesField({
  talles,
  value,
  max,
  abierto,
  borrador,
  disabled,
  onToggleAbierto,
  onChange,
  onBorradorChange,
}: {
  talles: string[]
  value: LineaTalle[]
  max: number
  abierto: boolean
  borrador: BorradorTalle | null
  disabled?: boolean
  onToggleAbierto: (abierto: boolean) => void
  onChange: (lineas: LineaTalle[]) => void
  onBorradorChange: (borrador: BorradorTalle | null) => void
}) {
  if (talles.length === 0) return null
  const conTalles = value.length > 0
  const pendiente = esBorradorTallePendiente(borrador, value, max)

  return (
    <div className="flex flex-1 flex-wrap items-center gap-2">
      <span className="text-xs font-medium text-muted">Talles:</span>
      {conTalles && !abierto && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((t) => (
            <span
              key={t.talle ?? '_'}
              className="rounded-full border border-border bg-card px-2.5 py-0.5 text-xs"
            >
              {t.cantidad}×{t.talle ?? 'sin talle'}
            </span>
          ))}
        </div>
      )}
      <Button
        variant="bare"
        type="button"
        onClick={() => onToggleAbierto(!abierto)}
        disabled={disabled || (abierto && pendiente)}
        className="text-xs text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
      >
        {abierto ? 'Listo' : conTalles ? 'Editar' : 'Cargar talles'}
      </Button>
      {abierto && (
        <div className="mt-1 w-full">
          <StockTalleLoader
            talles={talles}
            value={value}
            max={max}
            onChange={onChange}
            borrador={borrador}
            onBorradorChange={onBorradorChange}
            disabled={disabled}
          />
        </div>
      )}
    </div>
  )
}
