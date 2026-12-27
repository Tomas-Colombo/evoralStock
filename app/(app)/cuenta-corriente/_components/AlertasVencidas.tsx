'use client'

import { FranjaAlerta, FranjaAlertaItem } from '@/components/ui/FranjaAlerta'
import type { AlertaProveedorVencido } from '@/lib/types/cuenta-corriente'
import { formatearMontoMoneda } from '@/lib/utils/moneda'

/** Directo a las facturas vencidas de esa moneda, con la vuelta a este listado. */
function hrefDe(a: AlertaProveedorVencido, from: string): string {
  const qs = new URLSearchParams({ estadoFactura: 'vencidas', moneda: a.moneda, from })
  return `/cuenta-corriente/${a.id_proveedor}?${qs.toString()}`
}

function haceDias(dias: number): string {
  return `hace ${dias} ${dias === 1 ? 'día' : 'días'}`
}

/**
 * Aviso de la deuda con proveedores a la que se le pasó el plazo. Muestra
 * primero lo vencido hace más tiempo; sin plazo cargado no hay vencimiento.
 * "Ver" filtra el listado por vencidos; cada fila de "+N más" abre su cuenta.
 */
export function AlertasVencidas({
  alertas,
  total,
  from,
}: {
  alertas: AlertaProveedorVencido[]
  /** Todas las que hay: `alertas` viene con tope. */
  total: number
  from: string
}) {
  if (alertas.length === 0) return null
  const primera = alertas[0]

  return (
    <FranjaAlerta
      titulo="Deuda vencida"
      principal={primera.nombre}
      detalle={`${formatearMontoMoneda(primera.monto_vencido, primera.moneda)} · ${haceDias(primera.dias_vencido)}`}
      href="/cuenta-corriente?filtro=vencidos"
      total={total}
    >
      {(cerrar) => (
        <>
          {alertas.map((a) => (
            <FranjaAlertaItem
              key={`${a.id_proveedor}-${a.moneda}`}
              href={hrefDe(a, from)}
              onNavigate={cerrar}
              titulo={a.nombre}
              subtitulo={`${a.vencimientos} ${a.vencimientos === 1 ? 'vencida' : 'vencidas'} · ${haceDias(a.dias_vencido)}`}
            >
              <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-alerta-ink">
                {formatearMontoMoneda(a.monto_vencido, a.moneda)}
              </span>
            </FranjaAlertaItem>
          ))}
          {total > alertas.length && (
            <p className="pt-1 text-center text-xs text-muted md:col-span-2">
              +{total - alertas.length} más: elegí &quot;Vencidos&quot; en Mostrar para verlos todos.
            </p>
          )}
        </>
      )}
    </FranjaAlerta>
  )
}
