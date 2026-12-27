'use client'

import { Badge } from '@/components/ui/Badge'
import { FranjaAlerta, FranjaAlertaItem } from '@/components/ui/FranjaAlerta'
import type { AlertaReposicion } from '@/lib/types/reportes'

const hrefDe = (a: AlertaReposicion) => `/inventario?q=${encodeURIComponent(a.nombre)}`

/**
 * Bloque "Reposición urgente" de la home de inventario. Un click en cualquier
 * ítem (franja o modal) filtra la tabla de productos por nombre.
 */
export function AlertasReposicion({ alertas }: { alertas: AlertaReposicion[] }) {
  if (alertas.length === 0) return null
  const primera = alertas[0]

  return (
    <FranjaAlerta
      titulo="Reposición urgente"
      principal={primera.nombre}
      detalle={
        <>
          {primera.sku ? `${primera.sku} · ` : ''}
          {primera.disponibles} / {primera.stock_minimo}
          {primera.severidad === 'sin_stock' ? ' · sin stock' : ''}
        </>
      }
      href={hrefDe(primera)}
      total={alertas.length}
    >
      {(cerrar) =>
        alertas.map((a) => (
          <FranjaAlertaItem
            key={a.id_producto}
            href={hrefDe(a)}
            onNavigate={cerrar}
            titulo={a.nombre}
            subtitulo={a.sku}
          >
            <span className="whitespace-nowrap font-mono text-xs tabular-nums">
              {a.disponibles}/{a.stock_minimo}
            </span>
            <Badge variant={a.severidad === 'sin_stock' ? 'danger' : 'warning'}>
              {a.severidad === 'sin_stock' ? 'Sin stock' : 'Bajo'}
            </Badge>
          </FranjaAlertaItem>
        ))
      }
    </FranjaAlerta>
  )
}
