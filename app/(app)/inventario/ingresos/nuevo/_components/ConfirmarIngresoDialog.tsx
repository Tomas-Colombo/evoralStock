'use client'

import { useMemo, useState } from 'react'
import { ActualizarPrecioCheck } from '@/components/precios/ActualizarPrecioCheck'
import { ListaCambiosPrecio } from '@/components/precios/ListaCambiosPrecio'
import { useVistaPreviaDebounce } from '@/components/precios/useVistaPreviaDebounce'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { convertirUsdEnArs } from '@/lib/cotizacion/publico'
import { previsualizarPreciosAction } from '@/lib/precios/actions'
import type { Moneda } from '@/lib/types/moneda'

export interface FilaConfirmarIngreso {
  esNuevo: boolean
  idProducto: string
  costoUnitario: number | null
}

export function ConfirmarIngresoDialog({
  open,
  totalUnidades,
  puedeActualizarPrecio,
  puedeCargarCostos,
  idProveedor,
  agregarAIngresoId,
  moneda,
  cotizacion,
  filas,
  pending,
  refreshSignal,
  onConfirm,
  onCancel,
}: {
  open: boolean
  totalUnidades: number
  puedeActualizarPrecio: boolean
  puedeCargarCostos: boolean
  idProveedor: string | null
  agregarAIngresoId: string | null
  moneda: Moneda
  cotizacion?: { valor: number; fechaValor?: string | null; desactualizada?: boolean } | null
  filas: FilaConfirmarIngreso[]
  pending: boolean
  refreshSignal: number
  onConfirm: (opts: { actualizarPrecio: boolean; huellaPrecios: string | null }) => void
  onCancel: () => void
}) {
  const [actualizarPrecio, setActualizarPrecio] = useState(true)

  const tieneNuevos = filas.some((f) => f.esNuevo)
  const existentes = useMemo(() => {
    const vistos = new Set<string>()
    const res: { ids: string[]; costos: (number | null)[] } = { ids: [], costos: [] }
    for (const f of filas) {
      if (f.esNuevo || !f.idProducto || vistos.has(f.idProducto)) continue
      vistos.add(f.idProducto)
      let costoArs: number | null = null
      if (puedeCargarCostos && f.costoUnitario != null && f.costoUnitario > 0) {
        if (moneda === 'USD' && cotizacion?.valor && cotizacion.valor > 0) {
          costoArs = convertirUsdEnArs(f.costoUnitario, cotizacion.valor)
        } else if (moneda === 'ARS') {
          costoArs = f.costoUnitario
        }
      }
      res.ids.push(f.idProducto)
      res.costos.push(costoArs)
    }
    return res
  }, [filas, puedeCargarCostos, moneda, cotizacion])

  const previewKey =
    open && puedeActualizarPrecio && existentes.ids.length > 0
      ? `${refreshSignal}|${agregarAIngresoId ?? idProveedor ?? ''}|${existentes.ids.join(',')}|${existentes.costos.join(',')}`
      : null

  const preview = useVistaPreviaDebounce(
    previewKey,
    () =>
      previsualizarPreciosAction(
        agregarAIngresoId
          ? {
              idIngreso: agregarAIngresoId,
              simularProveedor: true,
              ids: existentes.ids,
              costos: existentes.costos,
            }
          : {
              ids: existentes.ids,
              costos: existentes.costos,
              simularProveedor: true,
              idProveedor: idProveedor || null,
            },
      ),
    0,
  )

  const cambios = preview.data?.cambios ?? []
  const primerosPrecios = preview.data?.primerosPrecios ?? []
  const actualizaEfectivo = Boolean(
    puedeActualizarPrecio && !preview.loading && !preview.error && cambios.length > 0 && actualizarPrecio,
  )

  return (
    <ConfirmDialog
      open={open}
      title="Confirmar ingreso"
      description={`Se van a generar ${totalUnidades} ítem(s) físicos con QR único y estado disponible. Esta acción no se puede deshacer.`}
      confirmLabel="Confirmar"
      cancelLabel="Cancelar"
      confirmDisabled={pending || preview.loading}
      onConfirm={() =>
        onConfirm({
          actualizarPrecio: actualizaEfectivo,
          huellaPrecios: actualizaEfectivo ? (preview.data?.huella ?? null) : null,
        })
      }
      onCancel={onCancel}
    >
      {puedeActualizarPrecio && (
        <div className="space-y-3">
          <ActualizarPrecioCheck
            checked={actualizarPrecio}
            onChange={setActualizarPrecio}
            loading={preview.loading}
            error={preview.error}
            cambiosCount={cambios.length}
            disabled={pending}
          />
          <ListaCambiosPrecio
            cambios={cambios}
            primerosPrecios={primerosPrecios}
            tieneNuevosProductos={tieneNuevos}
          />
        </div>
      )}
    </ConfirmDialog>
  )
}
