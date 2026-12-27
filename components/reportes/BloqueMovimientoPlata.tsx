import React from 'react'
import type { FinanzasFlujoRow } from '@/lib/types/reportes'
import { flujoAntesDeGastos } from '@/lib/reportes/dominio/flujo'
import { DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import { Card } from '@/components/ui/Card'
import { TIPO_CUENTA_DESTINO_LABEL, type TipoCuentaDestino } from '@/lib/types/cobros'

function formatMoney(value: number | null | undefined) {
  if (value == null) return 'Sin permiso'
  return Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' })
    .format(value)
    .replace(/\u00A0/g, ' ')
}

interface BloqueMovimientoPlataProps {
  flujo: FinanzasFlujoRow
  tieneGastos: boolean
  tieneConsignacion: boolean
  tieneCuentaCorriente?: boolean
}

export function BloqueMovimientoPlata({
  flujo,
  tieneGastos,
  tieneConsignacion,
  tieneCuentaCorriente = false,
}: BloqueMovimientoPlataProps) {
  const mostrarCuentaCorriente =
    Boolean(tieneCuentaCorriente) || (flujo.pagos_cuenta_corriente ?? 0) > 0
  const porAcreditarList = Object.entries(flujo.por_acreditar ?? {})
    .map(([cuenta, monto]) => ({ cuenta, monto }))
    .filter(x => x.monto > 0)

  return (
    <Card as="section" padding="none" aria-labelledby="h2-flujo" className="overflow-hidden">
      <div className="p-4 border-b border-border bg-panel">
        <h2 id="h2-flujo" className="font-display text-lg">Movimientos de dinero</h2>
      </div>
      
      <div className="overflow-x-auto">
        <DataTable>
          <THead className="sr-only">
            <Th>Concepto</Th>
            <Th>Detalle</Th>
            <Th align="right">Monto</Th>
          </THead>
          <TBody>
            <Tr>
              <Td className="font-medium text-ink">Cobrado</Td>
              <Td className="text-muted hidden sm:table-cell">Dinero que entró (ventas y saldos)</Td>
              <Td align="right" className="font-medium">{formatMoney(flujo.cobrado)}</Td>
            </Tr>
            {flujo.devuelto_clientes > 0 && (
              <Tr>
                <Td className="text-alerta-ink">Devuelto a clientes</Td>
                <Td className="text-muted hidden sm:table-cell">Reintegros por devoluciones o anulaciones</Td>
                <Td align="right" className="text-alerta-ink">
                  -{formatMoney(flujo.devuelto_clientes)}
                </Td>
              </Tr>
            )}
            {flujo.costo_procesamiento > 0 && (
              <Tr>
                <Td className="text-alerta-ink">Comisiones y retenciones</Td>
                <Td className="text-muted hidden sm:table-cell">Costo de procesadores de pago</Td>
                <Td align="right" className="text-alerta-ink">
                  -{formatMoney(flujo.costo_procesamiento)}
                </Td>
              </Tr>
            )}
            <Tr className="bg-panel/30">
              <Td className="text-ink">Compras de mercadería</Td>
              <Td className="text-muted hidden sm:table-cell">
                {mostrarCuentaCorriente
                  ? 'Compras al contado, pagadas al recibirlas'
                  : 'Se asumen pagadas al recibirlas'}
              </Td>
              <Td align="right">
                {flujo.compras_mercaderia != null && flujo.compras_mercaderia > 0 ? '-' : ''}{formatMoney(flujo.compras_mercaderia)}
              </Td>
            </Tr>
            {tieneConsignacion && (
              <Tr>
                <Td className="text-ink">Pagos a proveedores</Td>
                <Td className="text-muted hidden sm:table-cell">Rendiciones pagadas</Td>
                <Td align="right">
                  {flujo.pagos_proveedores != null && flujo.pagos_proveedores > 0 ? '-' : ''}{formatMoney(flujo.pagos_proveedores)}
                </Td>
              </Tr>
            )}
            {mostrarCuentaCorriente && (
              <Tr>
                <Td className="text-ink">Pagos de cuenta corriente</Td>
                <Td className="text-muted hidden sm:table-cell">Pagos a proveedores en cuenta corriente</Td>
                <Td align="right">
                  {flujo.pagos_cuenta_corriente != null && flujo.pagos_cuenta_corriente > 0 ? '-' : ''}{formatMoney(flujo.pagos_cuenta_corriente)}
                </Td>
              </Tr>
            )}
            {tieneGastos && (
              <Tr>
                <Td className="text-ink">Gastos operativos</Td>
                <Td className="text-muted hidden sm:table-cell">Pagos por gastos del negocio</Td>
                <Td align="right">
                  {flujo.gastos > 0 ? '-' : ''}{formatMoney(flujo.gastos)}
                </Td>
              </Tr>
            )}
            <Tr className="bg-panel font-bold text-base">
              <Td className="text-ink">
                {tieneGastos ? 'Flujo neto del período' : 'Flujo neto (antes de gastos)'}
              </Td>
              <Td className="text-muted hidden text-sm font-normal sm:table-cell">Diferencia entre entradas y salidas</Td>
              <Td align="right">
                {formatMoney(tieneGastos ? flujo.flujo_neto : flujoAntesDeGastos(flujo))}
              </Td>
            </Tr>
          </TBody>
        </DataTable>
      </div>

      {porAcreditarList.length > 0 && (
        <div className="p-4 bg-panel-2 border-t border-border">
          <h3 className="text-sm font-medium text-ink mb-1">Dinero por acreditar</h3>
          <p className="mb-2 text-xs text-muted">Todo lo cobrado que todavía no te depositaron, sin importar el período.</p>
          <ul className="space-y-1">
            {porAcreditarList.map(({ cuenta, monto }) => (
              <li key={cuenta} className="flex justify-between text-sm">
                <span className="text-muted-foreground">
                  {TIPO_CUENTA_DESTINO_LABEL[cuenta as TipoCuentaDestino] ?? cuenta}
                </span>
                <span className="tabular-nums font-medium">{formatMoney(monto)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}
