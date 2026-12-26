import React from 'react'
import Link from 'next/link'
import type { ResumenCuentaCorrienteMoneda } from '@/lib/types/cuenta-corriente'
import type { FinanzasPosicion } from '@/lib/types/reportes'
import { Card } from '@/components/ui/Card'
import { formatearMontoMoneda } from '@/lib/utils/moneda'

function formatMoney(value: number | null | undefined) {
  if (value == null) return 'Sin permiso'
  return Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value)
}

interface BloqueProveedoresProps {
  posicion: FinanzasPosicion | null
  errorConsignacion?: boolean
  tieneConsignacion?: boolean
  tieneCuentaCorriente?: boolean
  resumenCuentaCorriente?: ResumenCuentaCorrienteMoneda[] | null
  errorCuentaCorriente?: boolean
}

export function BloqueProveedores({
  posicion,
  errorConsignacion = false,
  tieneConsignacion = true,
  tieneCuentaCorriente = false,
  resumenCuentaCorriente = [],
  errorCuentaCorriente = false,
}: BloqueProveedoresProps) {
  const deuda = posicion?.deuda_proveedores

  return (
    <Card as="section" padding="none" aria-labelledby="h2-proveedores" className="overflow-hidden h-full flex flex-col">
      <div className="p-4 border-b border-border bg-panel flex flex-wrap justify-between items-center gap-2">
        <h2 id="h2-proveedores" className="font-display text-lg">Lo que debés</h2>
      </div>

      <div className="p-6 flex-1 flex flex-col justify-center space-y-6">
        {tieneConsignacion && (
          <div>
            <p className="text-sm font-medium text-muted uppercase tracking-wider mb-1">A proveedores</p>
            {errorConsignacion || !posicion ? (
              <p className="text-sm text-alerta-ink">
                No se pudo cargar la deuda por consignación.
              </p>
            ) : (
              <>
                <p className="font-display text-4xl tabular-nums text-ink leading-none">{formatMoney(deuda)}</p>
                <p className="text-sm text-muted mt-2">
                  Total acumulado en rendiciones pendientes de pago.
                </p>
                {deuda != null && deuda > 0 && (
                  <div className="mt-3">
                    <Link
                      href="/rendiciones?estado=pendiente"
                      className="inline-flex items-center text-sm font-medium underline text-ink hover:text-ink/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink rounded"
                    >
                      Ver rendiciones pendientes →
                    </Link>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tieneCuentaCorriente && (
          <div className={tieneConsignacion ? 'border-t border-border pt-4' : ''}>
            <p className="text-sm font-medium text-muted uppercase tracking-wider mb-2">
              Cuenta corriente
            </p>
            {errorCuentaCorriente || resumenCuentaCorriente == null ? (
              <p className="text-sm text-alerta-ink">
                No se pudo cargar el saldo de cuenta corriente.
              </p>
            ) : resumenCuentaCorriente.length === 0 ? (
              <p className="text-sm text-muted">Sin saldo pendiente.</p>
            ) : (
              <div className="space-y-2">
                {resumenCuentaCorriente.map((r) => {
                  const partesSub: string[] = []
                  if (r.vencido > 0) {
                    partesSub.push(`Vencido: ${formatearMontoMoneda(r.vencido, r.moneda)}`)
                  }
                  if (r.sin_valorizar > 0) {
                    partesSub.push(`${r.sin_valorizar} sin valorizar`)
                  }
                  if (partesSub.length === 0) {
                    partesSub.push('Al día')
                  }
                  return (
                    <div key={r.moneda} className="flex items-baseline justify-between gap-2">
                      <span className="font-display text-2xl tabular-nums text-ink">
                        {formatearMontoMoneda(r.saldo, r.moneda)}
                        {r.saldo < 0 ? ' (a favor)' : ''}
                      </span>
                      <span className="text-xs text-muted">
                        {partesSub.join(' · ')}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="mt-3">
              <Link
                href="/cuenta-corriente"
                className="inline-flex items-center text-sm font-medium underline text-ink hover:text-ink/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink rounded"
              >
                Ver cuenta corriente →
              </Link>
            </div>
          </div>
        )}
      </div>
    </Card>
  )
}
