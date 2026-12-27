import Link from 'next/link'
import type { CanalVenta } from '@/lib/types/ventas'
import { formatearNumeroVenta } from '@/lib/ventas/dominio/formato-numero'

/** Link a la venta con su cliente, para las tablas por prenda de Ventas. */
export function VentaCelda({
  idVenta,
  numero,
  cliente,
  canal,
  mostrarCanal,
  from,
}: {
  idVenta: string
  numero: number
  cliente: string | null
  canal: CanalVenta
  mostrarCanal: boolean
  /** La vista actual con sus filtros, para volver desde la venta. */
  from: string
}) {
  return (
    <>
      <Link
        href={`/ventas/${idVenta}?from=${encodeURIComponent(from)}`}
        className="whitespace-nowrap font-medium underline decoration-line-2 underline-offset-2 hover:decoration-ink"
      >
        {formatearNumeroVenta(numero)}
      </Link>
      <div className="text-xs text-muted">
        {cliente ?? 'Sin cliente'}
        {mostrarCanal && canal === 'revendedora' && ' · Revendedor'}
      </div>
    </>
  )
}
