'use client'

import { Field } from '@/components/ui/Field'
import { NumberInput } from '@/components/ui/NumberInput'
import { Select } from '@/components/ui/Select'
import { maxPorcentajeRegla } from '@/lib/precios/dominio/limites'
import type { TipoRegla, TipoValorRegla } from '@/lib/types/precios'

export function CampoValorRegla({
  formId,
  tipoRegla,
  tipoValor,
  modoPrecioFinal,
  precioFijoDisponible,
  precioFinalDisponible,
  valorPct,
  valorMonto,
  precioFinal,
  valorNum,
  costo,
  hintPorcentaje,
  onTipoValorChange,
  onValorPctChange,
  onValorMontoChange,
  onPrecioFinalChange,
}: {
  formId: string
  tipoRegla: TipoRegla
  tipoValor: TipoValorRegla
  modoPrecioFinal: boolean
  precioFijoDisponible: boolean
  precioFinalDisponible: boolean
  valorPct: string
  valorMonto: string
  precioFinal: string
  valorNum: number
  costo: number | null
  hintPorcentaje: string
  onTipoValorChange: (v: TipoValorRegla | 'precio_final') => void
  onValorPctChange: (v: string) => void
  onValorMontoChange: (v: string) => void
  onPrecioFinalChange: (v: string) => void
}) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field htmlFor="r-tv" label="Tipo de valor" required>
        <Select
          id="r-tv"
          form={formId}
          value={modoPrecioFinal ? 'precio_final' : tipoValor}
          onChange={(e) => onTipoValorChange(e.target.value as TipoValorRegla | 'precio_final')}
        >
          <option value="porcentaje">Porcentaje</option>
          <option value="monto_fijo">Monto fijo</option>
          {precioFijoDisponible && <option value="precio_fijo">Precio fijo</option>}
          {precioFinalDisponible && <option value="precio_final">Precio final</option>}
        </Select>
      </Field>

      {modoPrecioFinal ? (
        <Field htmlFor="r-pf" label="Precio final (ARS)" required>
          <NumberInput
            id="r-pf"
            form={formId}
            thousands
            value={precioFinal}
            onChange={(e) => onPrecioFinalChange(e.target.value)}
          />
        </Field>
      ) : tipoValor === 'porcentaje' ? (
        <Field
          htmlFor="r-vpct"
          label={tipoRegla === 'margen' ? 'Porcentaje de ganancia sobre el costo' : 'Porcentaje de descuento'}
          required
          hint={hintPorcentaje}
        >
          <div className="flex items-center gap-2">
            <NumberInput
              id="r-vpct"
              form={formId}
              min={0}
              max={maxPorcentajeRegla(tipoRegla)}
              step="any"
              value={valorPct}
              onChange={(e) => onValorPctChange(e.target.value)}
            />
            <span className="text-muted">%</span>
          </div>
        </Field>
      ) : tipoValor === 'precio_fijo' ? (
        <Field
          htmlFor="r-vm"
          label="Precio fijo (ARS)"
          required
          hint="No cambia aunque cambie el costo."
        >
          <NumberInput
            id="r-vm"
            form={formId}
            thousands
            value={valorMonto}
            onChange={(e) => onValorMontoChange(e.target.value)}
          />
          {costo == null && (
            <p className="mt-1 text-xs text-muted">
              Si el producto no tiene costo, se aplica cuando lo cargues.
            </p>
          )}
          {costo != null && valorNum > 0 && valorNum < costo && (
            <p className="mt-1 text-xs text-alerta-ink">
              Este precio es menor al costo: se vende a pérdida.
            </p>
          )}
        </Field>
      ) : (
        <Field
          htmlFor="r-vm"
          label={tipoRegla === 'margen' ? 'Ganancia en pesos sobre el costo (ARS)' : 'Monto a descontar (ARS)'}
          required
        >
          <NumberInput
            id="r-vm"
            form={formId}
            thousands
            value={valorMonto}
            onChange={(e) => onValorMontoChange(e.target.value)}
          />
        </Field>
      )}
    </div>
  )
}
