'use client'

import React from 'react'
import type { FinanzasResultadosRow } from '@/lib/types/reportes'

function formatMoney(value: number | null | undefined) {
  if (value == null) return 'Sin permiso'
  return Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' })
    .format(value)
    .replace(/\u00A0/g, ' ')
}

interface BloqueGananciaProps {
  resultados: FinanzasResultadosRow
  tieneGastos: boolean
}

import { construirLibroExcel } from '@/lib/export/excel'
import { descargarExcel } from '@/lib/export/descargarExcel'
import { DataTable, THead, TBody, Tr, Th, Td } from '@/components/ui/TableParts'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'

export function BloqueGanancia({ resultados, tieneGastos }: BloqueGananciaProps) {
  const exportarExcel = async () => {
    const filas: Record<string, unknown>[] = [
      { concepto: 'Vendiste (neto)', monto: resultados.ventas_netas },
      {
        concepto: 'Menos costo de mercadería',
        monto: resultados.costo_mercaderia != null ? -resultados.costo_mercaderia : 'Sin permiso',
      },
      {
        concepto: 'Ganancia antes de gastos',
        monto: resultados.ganancia_sobre_ventas ?? 'Sin permiso',
      },
    ]
    if (tieneGastos) {
      filas.push(
        { concepto: 'Menos gastos', monto: -resultados.gastos },
        { concepto: 'Ganancia final', monto: resultados.ganancia_final ?? 'Sin permiso' },
      )
    }

    const libro = await construirLibroExcel({
      titulo: 'Cómo se arma tu ganancia',
      subtitulo: resultados.mes,
      hojas: [
        {
          nombre: 'Ganancia',
          columnas: [
            { clave: 'concepto', titulo: 'Concepto', tipo: 'texto' },
            { clave: 'monto', titulo: 'Monto', tipo: 'moneda' },
          ],
          filas,
        },
      ],
    })

    descargarExcel(`ganancia-${resultados.mes}.xlsx`, libro)
  }

  return (
    <Card as="section" padding="none" aria-labelledby="h2-ganancia" className="overflow-hidden">
      <div className="p-4 border-b border-border bg-panel flex flex-wrap justify-between items-center gap-2">
        <h2 id="h2-ganancia" className="font-display text-lg">Cómo se arma tu ganancia</h2>
        <Button
          variant="secondary"
          size="sm"
          onClick={exportarExcel}
        >
          Exportar Excel
        </Button>
      </div>
      <div className="overflow-x-auto">
        <DataTable>
          <THead className="sr-only">
            <Th>Concepto</Th>
            <Th>Explicación</Th>
            <Th align="right">Monto</Th>
          </THead>
          <TBody>
            <Tr>
              <Td className="font-medium text-ink">Vendiste (neto)</Td>
              <Td className="text-muted hidden sm:table-cell">Ventas del período menos anulaciones</Td>
              <Td align="right" className="font-medium">{formatMoney(resultados.ventas_netas)}</Td>
            </Tr>
            <Tr>
              <Td className="text-alerta-ink">Menos costo de mercadería</Td>
              <Td className="text-muted hidden sm:table-cell">Lo que te costaron los productos que vendiste</Td>
              <Td align="right" className="text-alerta-ink">
                {resultados.costo_mercaderia != null && resultados.costo_mercaderia > 0 ? '-' : ''}{formatMoney(resultados.costo_mercaderia)}
              </Td>
            </Tr>
            <Tr className={tieneGastos ? 'bg-panel/50' : 'bg-panel font-medium text-base'}>
              <Td className="text-ink">Ganancia antes de gastos</Td>
              <Td className="text-muted hidden sm:table-cell"></Td>
              <Td align="right">{formatMoney(resultados.ganancia_sobre_ventas)}</Td>
            </Tr>
            {tieneGastos && (
              <>
                <Tr>
                  <Td className="text-alerta-ink">Menos gastos</Td>
                  <Td className="text-muted hidden sm:table-cell">Egresos operativos cargados en el período</Td>
                  <Td align="right" className="text-alerta-ink">
                    {resultados.gastos > 0 ? '-' : ''}{formatMoney(resultados.gastos)}
                  </Td>
                </Tr>
                <Tr className="bg-panel font-bold text-base">
                  <Td className="text-ink">Ganancia final</Td>
                  <Td className="text-muted hidden sm:table-cell">Lo que te quedó limpio</Td>
                  <Td align="right">{formatMoney(resultados.ganancia_final)}</Td>
                </Tr>
              </>
            )}
          </TBody>
        </DataTable>
      </div>
    </Card>
  )
}
