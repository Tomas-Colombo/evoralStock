'use client'

import React from 'react'
import { SelectUrl } from '@/components/filtros/SelectUrl'
import type { FinanzasRankingRow } from '@/lib/types/reportes'
import { Table, type Column } from '@/components/ui/Table'
import { construirLibroExcel } from '@/lib/export/excel'
import { descargarExcel } from '@/lib/export/descargarExcel'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'

function formatMoney(value: number | null | undefined) {
  if (value == null) return 'Sin permiso'
  return Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 }).format(value)
}

/**
 * Ganancia legible. `lineas_sin_costo` null significa sin permiso; con
 * permiso, una ganancia null es que ninguna venta tiene el costo cargado:
 * mostrarla como $0 la confundía con un producto que no dejó plata.
 */
function textoGanancia(r: FinanzasRankingRow): string {
  if (r.lineas_sin_costo == null) return 'Sin permiso'
  if (r.ganancia == null) return 'Costo pendiente'
  return formatMoney(r.ganancia)
}

interface BloqueRankingProps {
  ranking: FinanzasRankingRow[]
  ordenActual: string
}

export function BloqueRanking({ ranking, ordenActual }: BloqueRankingProps) {
  const exportarExcel = async () => {
    const filas = ranking.map((r) => ({
      nombre: r.nombre,
      unidades_vendidas: r.unidades_vendidas,
      monto_vendido: r.monto_vendido,
      ganancia: r.ganancia ?? textoGanancia(r),
    }))

    const libro = await construirLibroExcel({
      titulo: 'Ranking de productos',
      subtitulo: `Ordenado por: ${ordenActual}`,
      hojas: [
        {
          nombre: 'Ranking',
          columnas: [
            { clave: 'nombre', titulo: 'Producto', tipo: 'texto' },
            { clave: 'unidades_vendidas', titulo: 'Unidades vendidas', tipo: 'numero' },
            { clave: 'monto_vendido', titulo: 'Monto vendido', tipo: 'moneda' },
            { clave: 'ganancia', titulo: 'Ganancia', tipo: 'moneda' },
          ],
          filas,
        },
      ],
    })

    descargarExcel(`ranking-productos-${ordenActual}.xlsx`, libro)
  }

  const columns: Column<FinanzasRankingRow>[] = [
    {
      key: 'nombre',
      label: 'Producto',
      render: (item) => <span className="font-medium text-ink truncate max-w-[200px]" title={item.nombre}>{item.nombre}</span>
    },
    {
      key: 'unidades_vendidas',
      label: 'Unidades',
      align: 'right',
      render: (item) => <span className="tabular-nums text-ink">{item.unidades_vendidas}</span>
    },
    {
      key: 'monto_vendido',
      label: 'Monto vendido',
      align: 'right',
      render: (item) => <span className="tabular-nums text-ink">{formatMoney(item.monto_vendido)}</span>
    },
    {
      key: 'ganancia',
      label: 'Ganancia',
      align: 'right',
      render: (item) => {
        const sinCosto = item.lineas_sin_costo ?? 0
        return (
          <div>
            <span
              className={`tabular-nums font-medium ${item.ganancia == null ? 'text-muted' : 'text-ink'}`}
            >
              {textoGanancia(item)}
            </span>
            {/* Con parte de las ventas sin costo, la ganancia es solo la de las
                que sí lo tienen: se avisa para que no se lea como el total. */}
            {item.ganancia != null && sinCosto > 0 && (
              <div className="text-xs text-alerta-ink">
                {sinCosto} venta{sinCosto === 1 ? '' : 's'} sin costo
              </div>
            )}
          </div>
        )
      },
    }
  ]

  return (
    <Card as="section" padding="none" aria-labelledby="h2-ranking" className="overflow-hidden">
      <div className="p-4 border-b border-border bg-panel flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <h2 id="h2-ranking" className="font-display text-lg">Los que más rinden</h2>
        <div className="flex gap-2 w-full sm:w-auto">
          <SelectUrl
            id="ranking-orden"
            param="orden"
            valor={ordenActual}
            scroll={false}
            ariaLabel="Ordenar ranking por"
            className="h-9 sm:w-auto px-3 py-2 text-sm"
            opciones={[
              { value: 'ganancia', label: 'Mayor ganancia' },
              { value: 'unidades', label: 'Más unidades vendidas' },
              { value: 'monto', label: 'Mayor monto facturado' },
            ]}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={exportarExcel}
          >
            Exportar Excel
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <Table 
          columns={columns} 
          data={ranking} 
          emptyState="No hubo ventas de productos en este período."
        />
      </div>
    </Card>
  )
}
