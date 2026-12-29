import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { VentaListada } from '@/lib/dal/ventas/venta'
import { TablaVentas } from './TablaVentas'

function ventaMock(overrides: Partial<VentaListada> = {}): VentaListada {
  return {
    id_venta: 'v-1',
    id_tenant: 't-1',
    numero: 42,
    id_cliente: null,
    id_usuario_alta: null,
    fecha: '2026-12-22T12:00:00Z',
    forma_pago: 'efectivo',
    canal: 'local',
    id_revendedora: null,
    total: 15000,
    observaciones: null,
    estado_venta: 'registrada',
    fecha_anulacion: null,
    motivo_anulacion: null,
    created_at: '2026-12-22T12:00:00Z',
    updated_at: '2026-12-22T12:00:00Z',
    cliente: null,
    lineas_count: 3,
    ...overrides,
  }
}

describe('TablaVentas', () => {
  it('muestra N° como primera columna y quita Líneas', () => {
    render(<TablaVentas ventas={[ventaMock({ numero: 42, lineas_count: 3 })]} mostrarCanal={false} from="/ventas" />)

    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent?.trim())
    expect(headers[0]).toBe('N°')
    expect(headers).not.toContain('Líneas')

    expect(screen.getByText('42')).toBeInTheDocument()
  })
})
