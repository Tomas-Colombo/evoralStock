import Link from 'next/link'
import { Card } from '@/components/ui/Card'
import { DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import type { TenenciaRevendedora } from '@/lib/types/revendedoras'

/** Qué revendedoras tienen unidades de este producto. Sin tenencia no se
 *  muestra nada: la mayoría de los productos está entera en el local. */
export function FichaRevendedorasSection({ tenencias }: { tenencias: TenenciaRevendedora[] }) {
  if (tenencias.length === 0) return null

  const total = tenencias.reduce((acc, t) => acc + t.cantidad, 0)

  return (
    <Card as="section" padding="none" className="p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">En poder de revendedoras</h3>
        <span className="text-xs font-mono text-muted">
          {total} {total === 1 ? 'unidad' : 'unidades'}
        </span>
      </div>
      <div className="overflow-x-auto">
        <DataTable>
          <THead>
            <Th className="py-2 pr-3">Revendedora</Th>
            <Th align="right" className="py-2 pr-3">Unidades</Th>
            <Th align="right" className="py-2 pl-3">Detalle</Th>
          </THead>
          <TBody>
            {tenencias.map((t) => (
              <Tr key={t.id_revendedora}>
                <Td className="py-2 pr-3 font-medium">
                  {t.nombre} {t.apellido}
                </Td>
                <Td align="right" className="py-2 pr-3 font-mono">{t.cantidad}</Td>
                <Td align="right" className="py-2 pl-3">
                  <Link
                    href={`/revendedoras/${t.id_revendedora}/en-poder`}
                    className="text-xs font-semibold text-ink underline decoration-line-2 underline-offset-2 hover:decoration-ink"
                  >
                    Ver prendas
                  </Link>
                </Td>
              </Tr>
            ))}
          </TBody>
        </DataTable>
      </div>
    </Card>
  )
}
