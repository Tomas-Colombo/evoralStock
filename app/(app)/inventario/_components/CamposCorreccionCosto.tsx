'use client'

import { ActualizarPrecioCheck } from '@/components/precios/ActualizarPrecioCheck'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { Input } from '@/components/ui/Input'
import { NumberInput } from '@/components/ui/NumberInput'
import type { CorreccionCosto } from './useCorreccionCosto'

export function CampoCosto({
  correccion,
  etiqueta,
  error,
  disabled,
  autoFocus,
}: {
  correccion: CorreccionCosto
  etiqueta: string
  error?: string
  disabled?: boolean
  autoFocus?: boolean
}) {
  const { moneda, costoActual, costoStr, setCostoStr, cargando } = correccion
  const vigente =
    costoActual != null
      ? `Vigente: ${moneda === 'USD' ? 'US$' : '$'} ${costoActual.toLocaleString('es-AR', { minimumFractionDigits: moneda === 'USD' ? 2 : 0, maximumFractionDigits: 2 })}`
      : undefined

  return (
    <Field
      htmlFor="corregir-costo-monto"
      label={cargando ? etiqueta : `${etiqueta} (${moneda})`}
      hint={cargando ? 'Cargando costo…' : vigente}
      error={error}
    >
      <NumberInput
        id="corregir-costo-monto"
        thousands
        value={costoStr}
        onChange={(e) => setCostoStr(e.target.value)}
        disabled={disabled || cargando}
        autoFocus={autoFocus}
      />
    </Field>
  )
}

export function MotivoYAvisosCosto({
  correccion,
  disabled,
}: {
  correccion: CorreccionCosto
  disabled?: boolean
}) {
  const {
    motivo,
    setMotivo,
    avisos,
    mostrarCasillaPrecio,
    calculandoPrecio,
    previewError,
    cambiosCount,
    primerCambio,
    actualizarPrecio,
    setActualizarPrecio,
  } = correccion
  return (
    <>
      <Field
        htmlFor="corregir-costo-motivo"
        label="Motivo (opcional)"
        hint="Hasta 200 caracteres."
      >
        <Input
          id="corregir-costo-motivo"
          value={motivo}
          maxLength={200}
          placeholder="Ej.: precio acordado con el proveedor"
          onChange={(e) => setMotivo(e.target.value)}
          disabled={disabled}
        />
      </Field>

      {mostrarCasillaPrecio && (
        <ActualizarPrecioCheck
          checked={actualizarPrecio}
          onChange={setActualizarPrecio}
          loading={calculandoPrecio}
          error={previewError}
          cambiosCount={cambiosCount}
          precioAnterior={primerCambio?.precio_anterior}
          precioNuevo={primerCambio?.precio_nuevo}
          disabled={disabled}
        />
      )}

      {avisos.length > 0 && (
        <div className="rounded-md border border-line bg-card-2 p-3 text-xs text-muted space-y-1">
          <div className="font-medium text-text">Antes de guardar:</div>
          <ul className="list-disc pl-4 space-y-0.5">
            {avisos.map((aviso) => (
              <li key={aviso}>{aviso}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

/** Cierre de una corrección que dejó el precio de venta pendiente. */
export function PrecioDesactualizado({ onCerrar }: { onCerrar: () => void }) {
  return (
    <div className="space-y-4">
      <div className="rounded-md border border-line bg-card-2 p-4 text-sm space-y-2">
        <p className="font-medium text-text">El costo se corrigió correctamente.</p>
        <p className="text-muted">El precio de venta quedó pendiente de actualización.</p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" onClick={onCerrar}>
          Cerrar
        </Button>
      </div>
    </div>
  )
}
