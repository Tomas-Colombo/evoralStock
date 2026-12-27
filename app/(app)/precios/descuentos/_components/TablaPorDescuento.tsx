import Link from 'next/link'
import { anchoMontos, MontoColumna } from '@/components/ui/MontoColumna'
import { DataTable, TBody, Td, Th, THead, Tr } from '@/components/ui/TableParts'
import type { DescuentoOtorgado } from '@/lib/dal/ventas/descuento'
import { formatearPorcentaje } from '@/lib/utils/moneda'

/** Cuánto se llevó cada descuento; el nombre filtra el detalle de abajo. */
export function TablaPorDescuento({
  descuentos,
  totalDescuento,
  hrefDe,
}: {
  descuentos: DescuentoOtorgado[]
  totalDescuento: number
  hrefDe: (idRegla: string) => string
}) {
  const ancho = anchoMontos(descuentos.map((d) => ({ valor: d.monto })))
  return (
    <div className="overflow-x-auto">
      <DataTable>
        <THead>
          <Th>Descuento</Th>
          <Th align="right">Prendas</Th>
          <Th align="right">Otorgado</Th>
          <Th align="right">% del total</Th>
        </THead>
        <TBody>
          {descuentos.map((d) => (
            <Tr key={d.idRegla}>
              <Td>
                <Link
                  href={hrefDe(d.idRegla)}
                  scroll={false}
                  className="font-medium underline decoration-line-2 underline-offset-2 hover:decoration-ink"
                >
                  {d.nombre}
                </Link>
              </Td>
              <Td align="right" className="font-mono">
                {d.prendas}
              </Td>
              <Td align="right" className="whitespace-nowrap font-semibold">
                <MontoColumna valor={d.monto} ancho={ancho} />
              </Td>
              <Td align="right" className="font-mono text-muted">
                {totalDescuento > 0
                  ? formatearPorcentaje((d.monto / totalDescuento) * 100)
                  : '—'}
              </Td>
            </Tr>
          ))}
        </TBody>
      </DataTable>
    </div>
  )
}
