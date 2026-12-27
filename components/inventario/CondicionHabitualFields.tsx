'use client'

import { Field } from '@/components/ui/Field'
import { Select } from '@/components/ui/Select'
import { textoCondicionHabitual } from '@/lib/cuenta-corriente/dominio/condicion-pago'
import type { CondicionHabitual } from '@/lib/types/cuenta-corriente'
import { MONEDAS, MONEDA_LABEL, type Moneda } from '@/lib/types/moneda'
import { SelectorCondicionPago } from './SelectorCondicionPago'

/**
 * Condición de pago, plazo y moneda que se proponen al cargar mercadería de un
 * proveedor. La usan el alta del proveedor y "Condición habitual" en su cuenta.
 */
export function CondicionHabitualFields({
  idPrefix,
  valor,
  disabled = false,
  onChange,
}: {
  idPrefix: string
  valor: CondicionHabitual
  disabled?: boolean
  onChange: (next: CondicionHabitual) => void
}) {
  return (
    <div className="space-y-4">
      <Field label="Moneda habitual" htmlFor={`${idPrefix}-moneda`}>
        <Select
          id={`${idPrefix}-moneda`}
          value={valor.moneda}
          onChange={(e) => onChange({ ...valor, moneda: e.target.value as Moneda })}
          disabled={disabled}
        >
          {MONEDAS.map((m) => (
            <option key={m} value={m}>
              {MONEDA_LABEL[m]}
            </option>
          ))}
        </Select>
      </Field>

      <SelectorCondicionPago
        idPrefix={idPrefix}
        condicion={valor.condicion}
        plazoDias={valor.plazoDias}
        texto={textoCondicionHabitual(valor.condicion, valor.plazoDias)}
        puedeEditar
        disabled={disabled}
        onChange={(next) => onChange({ ...valor, ...next })}
      />
    </div>
  )
}
