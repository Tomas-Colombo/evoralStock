import type { RvpMisVentasRow } from '@/lib/types/revendedoras'

export interface VentaAgrupada {
  id_venta: string
  fecha_venta: string
  estado_venta: 'registrada' | 'anulada'
  liquidada: boolean
  total: number
  comision_total: number
  contacto_nombre: string | null
  contacto_telefono: string | null
  articulos: RvpMisVentasRow[]
}

/**
 * Agrupa las líneas de ventas de la revendedora por `id_venta`, acumulando
 * total, comisión y estado de liquidación de todos sus artículos.
 */
export function agruparVentas(rows: readonly RvpMisVentasRow[]): VentaAgrupada[] {
  const mapa = new Map<string, VentaAgrupada>()
  for (const r of rows) {
    const existente = mapa.get(r.id_venta)
    if (!existente) {
      mapa.set(r.id_venta, {
        id_venta: r.id_venta,
        fecha_venta: r.fecha_venta,
        estado_venta: r.estado_venta,
        liquidada: r.liquidada,
        total: r.precio_venta,
        comision_total: r.comision_total,
        contacto_nombre: r.contacto_nombre,
        contacto_telefono: r.contacto_telefono,
        articulos: [r],
      })
    } else {
      existente.total += r.precio_venta
      existente.comision_total += r.comision_total
      existente.liquidada = existente.liquidada && r.liquidada
      existente.articulos.push(r)
    }
  }
  return Array.from(mapa.values())
}
