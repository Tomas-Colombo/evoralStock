import Link from 'next/link'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { buildEtiquetasIngresoHref } from '@/lib/inventario/dominio/etiquetas'

/** Tarjeta al pie del ingreso confirmado con acceso a imprimir todas las etiquetas. */
export function EtiquetasIngresoCard({
  idIngreso,
  totalImprimibles,
}: {
  idIngreso: string
  totalImprimibles: number
}) {
  if (totalImprimibles <= 0) return null

  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="text-sm text-muted">
        Este ingreso tiene{' '}
        <b className="text-text tabular-nums">{totalImprimibles}</b>{' '}
        {totalImprimibles === 1
          ? 'ítem físico imprimible con QR único.'
          : 'ítems físicos imprimibles con QR único.'}
      </div>
      <Link href={buildEtiquetasIngresoHref(idIngreso)}>
        <Button size="sm" variant="secondary">
          Imprimir etiquetas ({totalImprimibles})
        </Button>
      </Link>
    </Card>
  )
}
