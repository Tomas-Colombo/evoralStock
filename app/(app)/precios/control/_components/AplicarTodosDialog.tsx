'use client'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { mensajeDeError } from '@/lib/errores/mensajes'
import type { ResumenAplicarPreciosFiltrados } from '@/lib/types/precios'

export function AplicarTodosDialog({
  open,
  resumen,
  loading,
  error,
  applying,
  onRetry,
  onConfirm,
  onCancel,
}: {
  open: boolean
  resumen: ResumenAplicarPreciosFiltrados | null
  loading: boolean
  error: string | null
  applying: boolean
  onRetry: () => void
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <ConfirmDialog
      open={open}
      title="Aplicar precios pendientes"
      description="Se aplicarán los precios calculados de todos los pendientes que coinciden con el filtro actual."
      confirmLabel={applying ? 'Aplicando…' : 'Confirmar'}
      cancelLabel="Cancelar"
      confirmDisabled={loading || Boolean(error) || applying || !resumen || resumen.total_pendientes === 0}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      {loading && <p className="text-sm text-muted">Calculando resumen…</p>}

      {!loading && error && (
        <div className="space-y-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm">
          <p className="text-danger">{mensajeDeError(error)}</p>
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      )}

      {!loading && !error && resumen && (
        <div className="space-y-2 text-sm">
          {resumen.total_pendientes === 0 ? (
            <p className="text-muted">No hay productos pendientes en el filtro actual.</p>
          ) : (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
              <dt className="text-muted">Pendientes en el filtro</dt>
              <dd className="text-right font-mono font-semibold">{resumen.total_pendientes}</dd>
              <dt className="text-muted">Suben</dt>
              <dd className="text-right font-mono text-success">{resumen.suben}</dd>
              <dt className="text-muted">Bajan</dt>
              <dd className="text-right font-mono text-alerta-ink">{resumen.bajan}</dd>
              <dt className="text-muted">Primer precio</dt>
              <dd className="text-right font-mono">{resumen.primer_precio}</dd>
              <dt className="text-muted">Quedan igual (sin regla o costo)</dt>
              <dd className="text-right font-mono text-muted">{resumen.sin_cambio_regla_o_costo}</dd>
            </dl>
          )}
        </div>
      )}
    </ConfirmDialog>
  )
}
