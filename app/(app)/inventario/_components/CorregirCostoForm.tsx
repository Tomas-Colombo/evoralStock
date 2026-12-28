'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { FormError } from '@/components/ui/FormError'
import { useToast } from '@/components/ui/Toast'
import { CampoCosto, MotivoYAvisosCosto, PrecioDesactualizado } from './CamposCorreccionCosto'
import { useCorreccionCosto, type CorreccionTarget } from './useCorreccionCosto'

export type { CorreccionTarget }

export function CorregirCostoForm({
  target,
  puedeActualizarPrecio = false,
  onCancel,
  onSaved,
}: {
  target: CorreccionTarget
  puedeActualizarPrecio?: boolean
  onCancel: () => void
  onSaved?: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()
  const correccion = useCorreccionCosto(target, puedeActualizarPrecio)
  const { cargando, errorCarga, listo, calculandoPrecio } = correccion

  const [errorSubmit, setErrorSubmit] = useState<string | null>(null)
  const [guardadoConPrecioDesactualizado, setGuardadoConPrecioDesactualizado] = useState(false)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!listo) return
    setErrorSubmit(null)

    start(async () => {
      const res = await correccion.guardar()
      if (!res.ok) {
        setErrorSubmit(res.mensaje)
        return
      }

      toast.success('Costo corregido.')
      router.refresh()
      onSaved?.()

      if (res.precioDesactualizado) setGuardadoConPrecioDesactualizado(true)
      else onCancel()
    })
  }

  if (guardadoConPrecioDesactualizado) return <PrecioDesactualizado onCerrar={onCancel} />

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="text-sm text-muted">
        Producto: <span className="font-medium text-text">{target.nombreProducto}</span>
      </div>

      {cargando && (
        <div className="rounded-md border border-line bg-card-2 px-3 py-2 text-sm text-muted">
          Cargando detalle de la corrección…
        </div>
      )}

      <FormError message={errorCarga} />
      <FormError message={errorSubmit} />

      {listo && (
        <>
          <CampoCosto correccion={correccion} etiqueta="Costo nuevo" disabled={pending} autoFocus />
          <MotivoYAvisosCosto correccion={correccion} disabled={pending} />
        </>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending || !listo || calculandoPrecio}>
          {pending ? 'Guardando…' : 'Guardar corrección'}
        </Button>
      </div>
    </form>
  )
}
