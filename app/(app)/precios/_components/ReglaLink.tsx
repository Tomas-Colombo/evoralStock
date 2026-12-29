import Link from 'next/link'
import type { ReactNode } from 'react'
import { hrefRegla } from '@/lib/precios/dominio/link-regla'

export function ReglaLink({
  idRegla,
  from,
  children,
}: {
  idRegla: string
  from: string
  children: ReactNode
}) {
  return (
    <Link
      href={hrefRegla(idRegla, from)}
      className="font-medium underline decoration-line-2 underline-offset-2 hover:decoration-ink"
    >
      {children}
    </Link>
  )
}
