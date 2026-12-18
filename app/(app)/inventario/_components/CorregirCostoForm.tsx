'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/ui/Field'
import { FormError } from '@/components/ui/FormError'
import { Input } from '@/components/ui/Input'
import { NumberInput } from '@/components/ui/NumberInput'
import { useToast } from '@/components/ui/Toast'
import type {
  AvisosCorreccionIngresoContexto,
  AvisosCorreccionProductoContexto,
} from '@/lib/dal/inventario/correccion-costo'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { construirAvisosCorreccionCosto } from '@/lib/inventario/dominio/correccion-costo'
import {
  corregirCostoIngresoAction,
  corregirCostoProductoAction,
  leerAvisosCorreccionIngresoAction,
  leerAvisosCorreccionProductoAction,
} from '../_actions/costos'

export type CorreccionTarget =
  | {
      camino: 'producto'
      idProducto: string
      nombreProducto: string
    }
  | {
      camino: 'ingreso'
      idIngreso: string
      idProducto: string
      nombreProducto: string
    }

type ContextoCargado =
  | { camino: 'producto'; data: AvisosCorreccionProductoContexto }
  | { camino: 'ingreso'; data: AvisosCorreccionIngresoContexto }

export function CorregirCostoForm({
  target,
  onCancel,
  onSaved,
}: {
  target: CorreccionTarget
  onCancel: () => void
  onSaved?: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [pending, start] = useTransition()

  const [cargandoAvisos, setCargandoAvisos] = useState(true)
  const [errorAvisos, setErrorAvisos] = useState<string | null>(null)
  const [contexto, setContexto] = useState<ContextoCargado | null>(null)

  const [costoStr, setCostoStr] = useState('')
  const [motivo, setMotivo] = useState('')
  const [errorSubmit, setErrorSubmit] = useState<string | null>(null)
  const [guardadoConPrecioDesactualizado, setGuardadoConPrecioDesactualizado] = useState(false)

  const idProducto = target.idProducto
  const idIngreso = target.camino === 'ingreso' ? target.idIngreso : null

  useEffect(() => {
    let cancelado = false

    async function cargar() {
      const res =
        target.camino === 'producto'
          ? await leerAvisosCorreccionProductoAction({ idProducto })
          : await leerAvisosCorreccionIngresoAction({ idIngreso: idIngreso!, idProducto })

      if (cancelado) return

      if (!res.ok || !res.data) {
        setErrorAvisos(mensajeDeError(res.ok ? 'error-consulta' : res.reason))
        setCargandoAvisos(false)
        return
      }

      if (target.camino === 'producto') {
        const data = res.data as AvisosCorreccionProductoContexto
        setContexto({ camino: 'producto', data })
        setCostoStr(data.costoActual != null ? String(data.costoActual) : '')
      } else {
        const data = res.data as AvisosCorreccionIngresoContexto
        setContexto({ camino: 'ingreso', data })
        setCostoStr(data.costoActual != null ? String(data.costoActual) : '')
      }
      setCargandoAvisos(false)
    }

    void cargar()
    return () => {
      cancelado = true
    }
  }, [target.camino, idIngreso, idProducto])

  const montoNuevo = costoStr.trim() === '' ? null : Number(costoStr)

  const avisosResultado = useMemo(() => {
    if (!contexto) return null
    if (contexto.camino === 'producto') {
      const d = contexto.data
      return construirAvisosCorreccionCosto({
        camino: 'producto',
        unidadesACambiar: d.unidadesACambiar,
        unidadesVendidas: d.unidadesVendidas,
        unidadesConsignacion: d.unidadesConsignacion,
        actualizaPrecioDesactualizado: true,
        moneda: d.moneda,
        montoNuevo,
        cotizacionAplicada: d.cotizacionAplicada,
        usdSinOriginal: d.usdSinOriginal,
      })
    }
    const d = contexto.data
    return construirAvisosCorreccionCosto({
      camino: 'ingreso',
      tipoIngreso: d.tipoIngreso,
      unidadesACambiar: d.unidadesACambiar,
      unidadesVendidas: d.unidadesVendidas,
      lineasEnIngreso: d.lineasEnIngreso,
      actualizaPrecioDesactualizado: d.actualizaCostoProducto,
      moneda: d.moneda,
      montoNuevo,
      cotizacionAplicada: d.cotizacionIngreso,
      cotizacionProducto: d.cotizacionProducto,
      usdSinOriginal: d.usdSinOriginal,
    })
  }, [contexto, montoNuevo])

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!contexto || cargandoAvisos || errorAvisos) return
    setErrorSubmit(null)

    if (montoNuevo == null || !Number.isFinite(montoNuevo) || Math.round(montoNuevo * 100) / 100 <= 0) {
      setErrorSubmit(mensajeDeError('costo-invalido'))
      return
    }

    start(async () => {
      const res =
        target.camino === 'producto'
          ? await corregirCostoProductoAction({
              idProducto: target.idProducto,
              costo: montoNuevo,
              motivo: motivo.trim() || null,
            })
          : await corregirCostoIngresoAction({
              idIngreso: target.idIngreso,
              idProducto: target.idProducto,
              costo: montoNuevo,
              motivo: motivo.trim() || null,
            })

      if (!res.ok) {
        setErrorSubmit(mensajeDeError(res.reason))
        return
      }

      toast.success('Costo corregido.')
      router.refresh()
      onSaved?.()

      const precioDesactualizado =
        target.camino === 'producto' ||
        Boolean((res.data as { costoProductoActualizado?: boolean } | undefined)?.costoProductoActualizado)

      if (precioDesactualizado) {
        setGuardadoConPrecioDesactualizado(true)
      } else {
        onCancel()
      }
    })
  }

  if (guardadoConPrecioDesactualizado) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-line bg-card-2 p-4 text-sm space-y-2">
          <p className="font-medium text-text">El costo se corrigió correctamente.</p>
          <p className="text-muted">
            El precio de venta quedó desactualizado. Podés aplicar el nuevo precio desde Control de precios.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cerrar
          </Button>
          <Link href="/precios/control">
            <Button type="button">Ir a Control de precios</Button>
          </Link>
        </div>
      </div>
    )
  }

  const monedaLabel = contexto?.data.moneda ?? 'ARS'

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="text-sm text-muted">
        Producto: <span className="font-medium text-text">{target.nombreProducto}</span>
      </div>

      {cargandoAvisos && (
        <div className="rounded-md border border-line bg-card-2 px-3 py-2 text-sm text-muted">
          Cargando detalle de la corrección…
        </div>
      )}

      <FormError message={errorAvisos} />
      <FormError message={errorSubmit} />

      {contexto && !cargandoAvisos && !errorAvisos && (
        <>
          <Field
            htmlFor="corregir-costo-monto"
            label={`Costo nuevo (${monedaLabel})`}
            hint={
              contexto.data.costoActual != null
                ? `Vigente: ${monedaLabel === 'USD' ? 'US$' : '$'} ${contexto.data.costoActual.toLocaleString('es-AR', { minimumFractionDigits: monedaLabel === 'USD' ? 2 : 0, maximumFractionDigits: 2 })}`
                : undefined
            }
          >
            <NumberInput
              id="corregir-costo-monto"
              thousands
              value={costoStr}
              onChange={(e) => setCostoStr(e.target.value)}
              disabled={pending}
              autoFocus
            />
          </Field>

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
              disabled={pending}
            />
          </Field>

          {avisosResultado && avisosResultado.avisos.length > 0 && (
            <div className="rounded-md border border-line bg-card-2 p-3 text-xs text-muted space-y-1">
              <div className="font-medium text-text">Antes de guardar:</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {avisosResultado.avisos.map((aviso) => (
                  <li key={aviso}>{aviso}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
        <Button
          type="submit"
          disabled={pending || cargandoAvisos || Boolean(errorAvisos) || !contexto}
        >
          {pending ? 'Guardando…' : 'Guardar corrección'}
        </Button>
      </div>
    </form>
  )
}
