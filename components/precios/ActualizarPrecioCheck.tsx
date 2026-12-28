'use client'

import { formatearMoneda } from '@/lib/utils/moneda'

export function ActualizarPrecioCheck({
  checked,
  onChange,
  loading = false,
  error = null,
  cambiosCount,
  precioAnterior,
  precioNuevo,
  disabled = false,
  id = 'actualizar-precio-check',
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  loading?: boolean
  error?: string | null
  cambiosCount: number
  precioAnterior?: number | null
  precioNuevo?: number | null
  disabled?: boolean
  id?: string
}) {
  if (loading) {
    return <p className="text-xs text-muted">Calculando vista previa de precios…</p>
  }

  if (error) {
    return (
      <p className="rounded-md border border-alerta-bd bg-alerta-bg px-3 py-2 text-xs text-alerta-ink">
        No se pudo calcular la vista previa de precios. Podés guardar igual y el precio queda pendiente.
      </p>
    )
  }

  if (cambiosCount <= 0) {
    return null
  }

  const textoUnitario =
    cambiosCount === 1 && precioNuevo != null
      ? ` (${precioAnterior != null ? formatearMoneda(precioAnterior) : 'Sin precio'} → ${formatearMoneda(precioNuevo)})`
      : ` (${cambiosCount} ${cambiosCount === 1 ? 'producto cambia' : 'productos cambian'})`

  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-card-2 px-3 py-2 text-sm"
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-primary"
      />
      <span>
        Actualizar precio de venta
        <span className="font-medium tabular-nums">{textoUnitario}</span>
      </span>
    </label>
  )
}
