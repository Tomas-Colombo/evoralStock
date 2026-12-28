'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { ActualizarPrecioCheck } from '@/components/precios/ActualizarPrecioCheck'
import { mensajeDeError } from '@/lib/errores/mensajes'
import { formatearMoneda } from '@/lib/utils/moneda'
import type { ResumenRevaluacionUsd } from '@/lib/dal/precios/cotizacion'
import {
  previsualizarRevaluacionUsdAction,
  revaluarCostosUsdAction,
} from '../../cotizacion/actions'

type ResultadoRevaluacion = {
  revaluados: number
  omitidos_sin_original: number
  sin_cambios: number
}

export function RevaluarUsdDialog({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean
  onClose: () => void
  onSuccess: (res: ResultadoRevaluacion) => void
}) {
  if (!open) return null
  return <RevaluarUsdDialogContent onClose={onClose} onSuccess={onSuccess} />
}

function RevaluarUsdDialogContent({
  onClose,
  onSuccess,
}: {
  onClose: () => void
  onSuccess: (res: ResultadoRevaluacion) => void
}) {
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [resumen, setResumen] = useState<ResumenRevaluacionUsd | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [staleNotice, setStaleNotice] = useState(false)
  const [actualizarPrecio, setActualizarPrecio] = useState(false)
  const reqIdRef = useRef(0)

  const aplicarResumen = useCallback((res: Awaited<ReturnType<typeof previsualizarRevaluacionUsdAction>>) => {
    if (!res.ok || !res.data) {
      setResumen(null)
      setPreviewError(res.ok ? 'sin-cotizacion-dolar' : res.reason)
      setActualizarPrecio(false)
      return
    }
    setResumen(res.data)
    setPreviewError(null)
    const tienePrecios = res.data.precios_suben !== null
    const cambios = (res.data.precios_suben ?? 0) + (res.data.precios_bajan ?? 0)
    setActualizarPrecio(tienePrecios && cambios > 0)
  }, [])

  const recargarResumen = useCallback(async () => {
    const id = ++reqIdRef.current
    setLoading(true)
    setPreviewError(null)
    try {
      const res = await previsualizarRevaluacionUsdAction()
      if (id !== reqIdRef.current) return
      aplicarResumen(res)
    } catch {
      if (id !== reqIdRef.current) return
      setResumen(null)
      setPreviewError('error-inesperado')
      setActualizarPrecio(false)
    } finally {
      if (id === reqIdRef.current) setLoading(false)
    }
  }, [aplicarResumen])

  useEffect(() => {
    let cancelado = false
    previsualizarRevaluacionUsdAction()
      .then((res) => {
        if (!cancelado) aplicarResumen(res)
      })
      .catch(() => {
        if (!cancelado) {
          setResumen(null)
          setPreviewError('error-inesperado')
          setActualizarPrecio(false)
        }
      })
      .finally(() => {
        if (!cancelado) setLoading(false)
      })
    return () => {
      cancelado = true
    }
  }, [aplicarResumen])

  const tienePermisosPrecio = resumen != null && resumen.precios_suben !== null
  const cambiosPrecios = resumen ? (resumen.precios_suben ?? 0) + (resumen.precios_bajan ?? 0) : 0
  const enviarActualizar = Boolean(tienePermisosPrecio && cambiosPrecios > 0 && actualizarPrecio)

  async function handleConfirm() {
    if (loading || submitting || previewError || !resumen) return
    setSubmitting(true)
    try {
      const res = await revaluarCostosUsdAction({
        actualizarPrecio: enviarActualizar,
        huellaPrecios: resumen.huella,
        cotizacionEsperada: resumen.cotizacion,
      })
      if (!res.ok) {
        if (res.reason === 'precios-cambiaron') {
          setStaleNotice(true)
          await recargarResumen()
          return
        }
        toast.error('No se pudo revaluar', mensajeDeError(res.reason))
        return
      }
      onSuccess(res.data!)
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <ConfirmDialog
      open={true}
      title="Actualizar costos y precios por el dólar"
      confirmLabel={submitting ? 'Actualizando…' : 'Confirmar actualización'}
      cancelLabel="Cancelar"
      confirmDisabled={loading || submitting || Boolean(previewError) || !resumen}
      onConfirm={() => void handleConfirm()}
      onCancel={onClose}
    >
      <div className="space-y-3 text-sm">
        {staleNotice && (
          <p className="rounded-md border border-alerta-bd bg-alerta-bg px-3 py-2 text-xs text-alerta-ink">
            Los precios o la cotización cambiaron mientras revisabas el resumen. Revisá los nuevos valores antes de confirmar.
          </p>
        )}

        {loading && <p className="text-xs text-muted">Calculando resumen de revaluación…</p>}

        {!loading && previewError && (
          <div className="space-y-2 rounded-md border border-alerta-bd bg-alerta-bg px-3 py-2 text-xs text-alerta-ink">
            <p>{mensajeDeError(previewError)}</p>
            <Button size="sm" variant="secondary" onClick={() => void recargarResumen()}>
              Reintentar
            </Button>
          </div>
        )}

        {!loading && resumen && (
          <>
            <p className="text-xs text-muted">
              Cotización vigente: <span className="font-semibold text-ink">{formatearMoneda(resumen.cotizacion)}</span>
            </p>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-md border border-border bg-card-2 p-3 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted">Costos que cambian</dt>
                <dd className="font-semibold tabular-nums">{resumen.costos_cambian}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Omitidos sin USD original</dt>
                <dd className="font-semibold tabular-nums">{resumen.omitidos}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Precios que suben</dt>
                <dd className="font-semibold tabular-nums">{resumen.precios_suben ?? '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Precios que bajan</dt>
                <dd className="font-semibold tabular-nums">{resumen.precios_bajan ?? '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Con precio fijo</dt>
                <dd className="font-semibold tabular-nums">{resumen.con_precio_fijo ?? '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Sin regla</dt>
                <dd className="font-semibold tabular-nums">{resumen.sin_regla ?? '—'}</dd>
              </div>
              <div className="col-span-2 flex justify-between">
                <dt className="text-muted">Quedarían debajo del costo</dt>
                <dd className="font-semibold tabular-nums">{resumen.debajo_del_costo ?? '—'}</dd>
              </div>
            </dl>

            {!tienePermisosPrecio ? (
              <p className="rounded-md border border-border bg-card-2 px-3 py-2 text-xs text-muted">
                Sin permiso completo para editar precios: los costos se revaluarán y los precios quedarán pendientes en Control.
              </p>
            ) : (
              <ActualizarPrecioCheck
                checked={actualizarPrecio}
                onChange={setActualizarPrecio}
                cambiosCount={cambiosPrecios}
                disabled={submitting}
              />
            )}
          </>
        )}
      </div>
    </ConfirmDialog>
  )
}
