import Link from 'next/link'

/**
 * Enlace compacto para imprimir etiquetas de un producto o talle,
 * o "—" si no quedan unidades imprimibles.
 */
export function EnlaceImprimirEtiquetas({
  href,
  cantidad,
  label = 'Imprimir',
}: {
  href: string
  cantidad: number
  label?: string
}) {
  if (cantidad <= 0) {
    return <span className="text-muted">—</span>
  }
  return (
    <Link
      href={href}
      className="whitespace-nowrap text-xs font-semibold text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
    >
      {label} ({cantidad})
    </Link>
  )
}
