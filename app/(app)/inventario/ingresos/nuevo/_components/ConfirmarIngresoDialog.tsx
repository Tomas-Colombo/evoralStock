'use client'

import { useMemo, useState } from 'react'
import { ActualizarPrecioCheck } from '@/components/precios/ActualizarPrecioCheck'
import { ListaCambiosPrecio } from '@/components/precios/ListaCambiosPrecio'
import { useVistaPreviaDebounce } from '@/components/precios/useVistaPreviaDebounce'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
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
      const costo =
        puedeCargarCostos && f.costoUnitario != null && f.costoUnitario > 0 ? f.costoUnitario : null
      res.ids.push(f.idProducto)
      res.costos.push(costo)
    }
    return res
  }, [filas, puedeCargarCostos])

  const previewKey =
    open && puedeActualizarPrecio && existentes.ids.length > 0
      ? `${refreshSignal}|${moneda}|${agregarAIngresoId ?? idProveedor ?? ''}|${existentes.ids.join(',')}|${existentes.costos.join(',')}`
      : null

  const preview = useVistaPreviaDebounce(
    previewKey,
    () =>
      previsualizarPreciosAction({
        ...(agregarAIngresoId
          ? { idIngreso: agregarAIngresoId, simularProveedor: true }
          : { simularProveedor: true, idProveedor: idProveedor || null }),
        ids: existentes.ids,
        ...(moneda === 'USD' ? { costosUsd: existentes.costos } : { costos: existentes.costos }),
      }),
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
