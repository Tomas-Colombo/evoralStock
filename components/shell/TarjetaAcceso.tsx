import type { ReactNode } from 'react'
import Link from 'next/link'

interface TarjetaAccesoProps {
  href: string
  /** Rótulo chico de arriba ("Configurar"). */
  rotulo: string
  /** Lo que va en la esquina: un número de orden o un aviso. */
  marca?: ReactNode
  titulo: string
  descripcion: string
}

/**
 * Tarjeta grande de navegación que va debajo de la franja, dentro de un `grid`
 * (Precios y Cuentas, Ventas). Para accesos secundarios va `BandAction`.
 */
export function TarjetaAcceso({ href, rotulo, marca, titulo, descripcion }: TarjetaAccesoProps) {
  return (
    <Link
      href={href}
      className="band-lift flex flex-col rounded-lg border border-line-2 bg-card p-5 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-petrol focus:outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="eyebrow text-petrol">{rotulo}</span>
        {marca}
      </div>
      <div className="mt-3 font-display text-xl">{titulo}</div>
      <p className="mb-5 mt-2 text-sm text-muted">{descripcion}</p>
      <div className="mt-auto flex items-center justify-between border-t border-line pt-3">
        <span className="text-sm font-semibold text-petrol">Abrir</span>
        <span
          aria-hidden
          className="flex h-7 w-7 items-center justify-center rounded-full bg-band text-band-ink"
        >
          →
        </span>
      </div>
    </Link>
  )
}
