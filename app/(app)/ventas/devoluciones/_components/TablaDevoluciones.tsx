import { Badge } from '@/components/ui/Badge'
import { anchoMontos, MontoColumna } from '@/components/ui/MontoColumna'
import { DataTable, TBody, Td, Th, THead, Tr } from '@/components/ui/TableParts'
import type { DevolucionCambioRow } from '@/lib/dal/ventas/devolucion-cambio'
import { ZONA_HORARIA } from '@/lib/utils/hoy'
import { PrendaCelda } from '@/components/ventas/PrendaCelda'
import { VentaCelda } from '@/components/ventas/VentaCelda'

const FORMATO_FECHA = new Intl.DateTimeFormat('es-AR', { timeZone: ZONA_HORARIA })

/** Una fila por prenda que volvió, con lo que se llevó el cliente si fue un cambio. */
export function TablaDevoluciones({
  filas,
  puedeVerInventario,
  mostrarCanal,
  from,
}: {
  filas: DevolucionCambioRow[]
  puedeVerInventario: boolean
  mostrarCanal: boolean
  /** Esta misma vista con sus filtros, para volver desde la venta. */
  from: string
}) {
  const anchoDevuelto = anchoMontos(
    filas.filter((f) => f.reintegrado > 0).map((f) => ({ valor: f.reintegrado })),
  )
  const anchoCobrado = anchoMontos(
    filas.filter((f) => f.diferencia_cobrada > 0).map((f) => ({ valor: f.diferencia_cobrada })),
  )

  return (
    <div className="overflow-x-auto">
      <DataTable>
        <THead>
          <Th>Fecha</Th>
          <Th>Tipo</Th>
          <Th>Prenda que volvió</Th>
          <Th>Se llevó</Th>
          <Th>Motivo</Th>
          <Th align="right">Devuelto</Th>
          <Th align="right">Cobrado</Th>
          <Th>Venta</Th>
        </THead>
        <TBody>
          {filas.map((f) => (
            <Tr key={f.id_movimiento}>
              <Td className="whitespace-nowrap">{FORMATO_FECHA.format(new Date(f.fecha))}</Td>
              <Td>{f.tipo === 'cambio' ? 'Cambio' : 'Devolución'}</Td>
              <Td>
                <PrendaCelda
                  nombre={f.producto}
                  talle={f.talle}
                  qr={f.qr_code}
                  enlazar={puedeVerInventario}
                />
                {f.para_revisar && (
                  <div className="mt-1">
                    <Badge variant="warning">Fallada, para revisar</Badge>
                  </div>
                )}
              </Td>
              <Td>
                {f.producto_entregado ? (
                  <PrendaCelda
                    nombre={f.producto_entregado}
                    talle={f.talle_entregado}
                    qr={f.qr_entregado}
                    enlazar={puedeVerInventario}
                  />
                ) : (
                  <span className="text-muted">—</span>
                )}
              </Td>
              <Td className="max-w-64 break-words">
                {f.motivo?.trim() || <span className="text-muted">—</span>}
              </Td>
              <Td align="right" className="whitespace-nowrap">
                {f.reintegrado > 0 ? (
                  <MontoColumna valor={f.reintegrado} ancho={anchoDevuelto} />
                ) : (
                  <span className="text-muted">—</span>
                )}
              </Td>
              <Td align="right" className="whitespace-nowrap">
                {f.diferencia_cobrada > 0 ? (
                  <MontoColumna valor={f.diferencia_cobrada} ancho={anchoCobrado} />
                ) : (
                  <span className="text-muted">—</span>
                )}
              </Td>
              <Td>
                <VentaCelda
                  idVenta={f.id_venta}
                  numero={f.numero_venta}
                  cliente={f.cliente}
                  canal={f.canal}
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
