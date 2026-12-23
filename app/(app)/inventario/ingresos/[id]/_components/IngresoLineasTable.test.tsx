// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { IngresoLineasTable } from './IngresoLineasTable'
import type { IngresoMercaderiaDetalleRow } from '@/lib/types/inventario'

const baseDetalle: IngresoMercaderiaDetalleRow = {
  id_detalle: 'det-1',
  id_tenant: 'ten-1',
  id_ingreso: 'ing-1',
  id_producto: 'prod-1',
  cantidad: 2,
  costo_unitario: 5000,
  talle: 'M',
  created_at: '2026-12-18T10:00:00Z',
}

describe('IngresoLineasTable — costo tachado original (REQ-CORR-04)', () => {
  it('en pesos con dos correcciones tacha el original (5.000) y muestra el último corregido (3.500)', () => {
    render(
      <IngresoLineasTable
        detalles={[baseDetalle]}
        mostrarCostos
        readonly
        puedeCargarCostos
        pending={false}
        totalCantidad={2}
        totalCosto={7000}
        hayCostoPendiente={false}
        costosPendientes={{}}
        onCostoPendienteChange={() => {}}
        onGuardarCostoPendiente={() => {}}
        onRemoveLinea={() => {}}
        productoNombre={() => 'Remera'}
        correccionesPorDetalle={{
          'det-1': {
            idCorreccion: 'corr-2',
            idDetalle: 'det-1',
            moneda: 'ARS',
            costoAnterior: 4000,
            costoNuevo: 3500,
            costoAnteriorUsd: null,
            costoNuevoUsd: null,
            cotizacionAplicada: null,
            motivo: 'segunda',
            createdAt: '2026-12-18T12:00:00Z',
            usuarioNombre: 'Ana',
          },
        }}
      />,
    )

    const tachado = screen.getByText('$ 5.000')
    expect(tachado.className).toContain('line-through')
    expect(screen.queryByText('$ 4.000')).toBeNull()
    expect(screen.getByText('$ 3.500')).toBeInTheDocument()
  })

  it('en dólares con dos correcciones (US$ 10 → 8 → 7) tacha el original (US$ 10,00) y muestra US$ 7,00', () => {
    render(
      <IngresoLineasTable
        detalles={[
          {
            ...baseDetalle,
            costo_unitario: 10000,
            costo_original_usd: 10,
          },
        ]}
        mostrarCostos
        readonly
        puedeCargarCostos
        pending={false}
        totalCantidad={2}
        totalCosto={14000}
        hayCostoPendiente={false}
        costosPendientes={{}}
        onCostoPendienteChange={() => {}}
        onGuardarCostoPendiente={() => {}}
        onRemoveLinea={() => {}}
        productoNombre={() => 'Aros'}
        correccionesPorDetalle={{
          'det-1': {
            idCorreccion: 'corr-2',
            idDetalle: 'det-1',
            moneda: 'USD',
            costoAnterior: 8000,
            costoNuevo: 7000,
            costoAnteriorUsd: 8,
            costoNuevoUsd: 7,
            cotizacionAplicada: 1000,
            motivo: null,
            createdAt: '2026-12-18T12:00:00Z',
            usuarioNombre: null,
          },
        }}
      />,
    )

    const tachado = screen.getByText('US$ 10,00')
    expect(tachado.className).toContain('line-through')
    expect(screen.queryByText('US$ 8,00')).toBeNull()
    expect(screen.getByText(/US\$ 7,00/)).toBeInTheDocument()
  })
})

describe('IngresoLineasTable — columna Etiquetas', () => {
  it('oculta la columna Etiquetas en borrador', () => {
    render(
      <IngresoLineasTable
        idIngreso="ing-1"
        detalles={[baseDetalle]}
        mostrarCostos
        readonly={false}
        puedeCargarCostos
        pending={false}
        totalCantidad={2}
        totalCosto={10000}
        hayCostoPendiente={false}
        costosPendientes={{}}
        onCostoPendienteChange={() => {}}
        onGuardarCostoPendiente={() => {}}
        onRemoveLinea={() => {}}
        productoNombre={() => 'Remera'}
      />,
    )

    expect(screen.queryByText('Etiquetas')).toBeNull()
  })

  it('muestra conteo por producto + talle, "Todos los talles" y solo en la primera línea si repite producto + talle', () => {
    const detalles: IngresoMercaderiaDetalleRow[] = [
      { ...baseDetalle, id_detalle: 'det-1', id_producto: 'prod-1', talle: 'M', cantidad: 2 },
      { ...baseDetalle, id_detalle: 'det-2', id_producto: 'prod-1', talle: 'M', cantidad: 3 },
      { ...baseDetalle, id_detalle: 'det-3', id_producto: 'prod-1', talle: 'L', cantidad: 1 },
      { ...baseDetalle, id_detalle: 'det-4', id_producto: 'prod-2', talle: 'S', cantidad: 2 },
    ]
    render(
      <IngresoLineasTable
        idIngreso="ing-1"
        conteoImprimibles={{
          total: 6,
          porProducto: { 'prod-1': 6, 'prod-2': 0 },
          porProductoTalle: {
            'prod-1::M': 4,
            'prod-1::L': 2,
            'prod-2::S': 0,
          },
        }}
        detalles={detalles}
        mostrarCostos={false}
        readonly
        puedeCargarCostos={false}
        pending={false}
        totalCantidad={8}
        totalCosto={null}
        hayCostoPendiente={false}
        costosPendientes={{}}
        onCostoPendienteChange={() => {}}
        onGuardarCostoPendiente={() => {}}
        onRemoveLinea={() => {}}
        productoNombre={(id) => (id === 'prod-1' ? 'Remera' : 'Buzo')}
      />,
    )

    // prod-1 + M aparece una sola vez con 4 (suma de las dos líneas), no dos veces
    const linksM = screen.getAllByRole('link', { name: 'Imprimir (4)' })
    expect(linksM).toHaveLength(1)
    expect(linksM[0]).toHaveAttribute(
      'href',
      '/inventario/imprimir-etiquetas?ingreso=ing-1&producto=prod-1&talle=M',
    )

    // Todos los talles para prod-1 (tiene M y L)
    const linkTodos = screen.getByRole('link', { name: 'Todos los talles (6)' })
    expect(linkTodos).toHaveAttribute(
      'href',
      '/inventario/imprimir-etiquetas?ingreso=ing-1&producto=prod-1',
    )

    // prod-1 + L
    expect(screen.getByRole('link', { name: 'Imprimir (2)' })).toHaveAttribute(
      'href',
      '/inventario/imprimir-etiquetas?ingreso=ing-1&producto=prod-1&talle=L',
    )

    // prod-2 sin imprimibles -> "—"
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1)
  })
})
