'use client'

import { Field } from '@/components/ui/Field'
import { NumberInput } from '@/components/ui/NumberInput'
import { Select } from '@/components/ui/Select'
import {
  calcularFechaVencimiento,
  textoCondicionAplicada,
} from '@/lib/cuenta-corriente/dominio/condicion-pago'
import type { CondicionPago } from '@/lib/types/cuenta-corriente'

/**
 * Selector de condición de pago compartido por Nuevo ingreso y Nuevo producto (REQ-CCP-12).
 * Solo editable con permiso `cuenta_corriente.editar` y cuando no está fijo (ej. al agregar parte).
 * Los demás operadores ven únicamente el texto descriptivo de la condición aplicada.
 */
export function SelectorCondicionPago({
  idPrefix = 'selector',
  condicion,
  plazoDias,
  fechaIngresoIso = '',
  texto: textoPropio,
  puedeEditar,
  fijo = false,
  fechaVencimientoFija,
  disabled = false,
  onChange,
}: {
  /** Distinto si hay dos en pantalla: el alta de proveedor se abre sobre el ingreso. */
  idPrefix?: string
  condicion: CondicionPago
  plazoDias: number | null
  /** Para calcular el vencimiento que se muestra. */
  fechaIngresoIso?: string
  /** Reemplaza la descripción del ingreso cuando todavía no hay uno. */
  texto?: string
  puedeEditar: boolean
  fijo?: boolean
  fechaVencimientoFija?: string | null
  disabled?: boolean
  onChange?: (next: { condicion: CondicionPago; plazoDias: number | null }) => void
}) {
  const fechaVencimiento = fijo
    ? (fechaVencimientoFija ?? null)
    : calcularFechaVencimiento(condicion, fechaIngresoIso, plazoDias)
  const texto = textoPropio ?? textoCondicionAplicada(condicion, fechaVencimiento)

  if (!puedeEditar || fijo) {
    return (
      <p className="text-xs text-muted" data-testid="condicion-pago-texto">
        {texto}
      </p>
    )
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Condición de pago" htmlFor={`${idPrefix}-condicion-pago`}>
        <Select
          id={`${idPrefix}-condicion-pago`}
          value={condicion}
          disabled={disabled}
          onChange={(e) => {
            const nextCond = e.target.value as CondicionPago
            onChange?.({
              condicion: nextCond,
              plazoDias: nextCond === 'contado' ? null : plazoDias,
            })
          }}
        >
          <option value="contado">Contado (abonado)</option>
          <option value="cuenta_corriente">Cuenta corriente (a abonar)</option>
        </Select>
        {/* Dentro del campo: queda a la misma altura que la ayuda del plazo. */}
        <p className="text-xs text-muted" data-testid="condicion-pago-texto">
          {texto}
        </p>
      </Field>

      {condicion === 'cuenta_corriente' && (
        <Field
          label="Plazo en días (opcional)"
          htmlFor={`${idPrefix}-plazo-dias`}
          hint="Pasado el plazo, aparece un aviso en Cuenta corriente. Sin plazo, nunca vence."
        >
          <NumberInput
            id={`${idPrefix}-plazo-dias`}
            min={1}
            max={365}
            step={1}
            value={plazoDias == null ? '' : String(plazoDias)}
            placeholder="Sin vencimiento"
            disabled={disabled}
            onChange={(e) => {
              const raw = e.target.value.trim()
              if (!raw) {
                onChange?.({ condicion, plazoDias: null })
                return
              }
              const num = Number(raw)
              if (Number.isInteger(num) && num >= 1 && num <= 365) {
                onChange?.({ condicion, plazoDias: num })
              }
            }}
          />
        </Field>
      )}
    </div>
  )
}
