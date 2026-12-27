import { anchoMontos, MontoColumna } from '@/components/ui/MontoColumna'
import { DataTable, TBody, Td, Th, THead, Tr } from '@/components/ui/TableParts'
import type { LineaConDescuentoRow } from '@/lib/dal/ventas/descuento'
import { ZONA_HORARIA } from '@/lib/utils/hoy'
import { formatearPorcentaje } from '@/lib/utils/moneda'
import { PrendaCelda } from '@/components/ventas/PrendaCelda'
import { VentaCelda } from '@/components/ventas/VentaCelda'

const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_HORARIA })

/** Una fila por prenda vendida con descuento: de cuánto a cuánto se vendió. */
export function TablaLineasDescuento({
  lineas,
  puedeVerInventario,
  mostrarCanal,
  mostrarVendedor,
  from,
}: {
  lineas: LineaConDescuentoRow[]
  puedeVerInventario: boolean
  mostrarCanal: boolean
  mostrarVendedor: boolean
  from: string
}) {
  const anchoLista = anchoMontos(lineas.map((l) => ({ valor: l.precio_lista })))
  const anchoDescuento = anchoMontos(lineas.map((l) => ({ valor: l.descuento })))
  const anchoFinal = anchoMontos(lineas.map((l) => ({ valor: l.precio_final })))

  return (
    <div className="overflow-x-auto">
      <DataTable>
        <THead>
          <Th>Fecha</Th>
          <Th>Prenda</Th>
          <Th>Descuento</Th>
          <Th align="right">Precio de lista</Th>
          <Th align="right">Descontado</Th>
          <Th align="right">Vendido a</Th>
          {mostrarVendedor && <Th>Vendedor</Th>}
          <Th>Venta</Th>
        </THead>
        <TBody>
          {lineas.map((l) => (
            <Tr key={l.id_detalle_venta}>
              <Td className="whitespace-nowrap">{FORMATO_FECHA.format(new Date(l.fecha))}</Td>
              <Td>
                <PrendaCelda
                  nombre={l.producto}
                  talle={l.talle}
                  qr={l.qr_code}
                  enlazar={puedeVerInventario}
                />
              </Td>
              <Td>{l.nombres_descuentos.join(' + ')}</Td>
              <Td align="right" className="whitespace-nowrap">
                <MontoColumna valor={l.precio_lista} ancho={anchoLista} />
              </Td>
              <Td align="right" className="whitespace-nowrap">
                <MontoColumna
                  valor={l.descuento}
                  ancho={anchoDescuento}
                  className="font-semibold"
                />
                {l.precio_lista > 0 && (
                  <div className="font-mono text-xs text-muted">
                    {formatearPorcentaje((l.descuento / l.precio_lista) * 100)}
                  </div>
                )}
              </Td>
              <Td align="right" className="whitespace-nowrap">
                <MontoColumna valor={l.precio_final} ancho={anchoFinal} />
              </Td>
              {mostrarVendedor && (
                <Td>{l.vendedor ?? <span className="text-muted">—</span>}</Td>
              )}
              <Td>
                <VentaCelda
                  idVenta={l.id_venta}
                  numero={l.numero_venta}
                  cliente={l.cliente}
                  canal={l.canal}
                  mostrarCanal={mostrarCanal}
                  from={from}
                />
              </Td>
            </Tr>
          ))}
        </TBody>
      </DataTable>
    </div>
  )
}
