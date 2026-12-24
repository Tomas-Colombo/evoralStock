// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IngresoDetalleView } from './IngresoDetalleView'

const mockRefresh = vi.fn()
const mockCompletarCostoIngresoAction = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn(), back: vi.fn() }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}))

vi.mock('../../../_actions/ingresos', () => ({
  completarCostoIngresoAction: (input: unknown) => mockCompletarCostoIngresoAction(input),
  confirmarIngresoAction: vi.fn(),
  importarRemitoAction: vi.fn(),
  removeIngresoDetalleAction: vi.fn(),
}))

afterEach(() => cleanup())

describe('IngresoDetalleView — completar costo en USD', () => {
  it('al completar en USD muestra el valor en dólares y su equivalente en pesos, nunca los dólares como pesos', async () => {
    mockCompletarCostoIngresoAction.mockResolvedValueOnce({
      ok: true,
      data: {
        itemsActualizados: 5,
        detalles: [{ idDetalle: 'det-1', costoUnitario: 28000, costoOriginalUsd: 20 }],
      },
    })

    render(
      <IngresoDetalleView
        ingreso={{
          id_ingreso: 'ing-1',
          id_tenant: 't-1',
          id_proveedor: 'prov-1',
          tipo_ingreso: 'compra',
          fecha: '2026-03-10T12:00:00Z',
          numero_remito: null,
          numero_parte: 1,
          pdf_url: null,
          observaciones: null,
          confirmado: true,
          cancelado_at: null,
          motivo_cancelacion: null,
          id_usuario_alta: 'u-1',
          condicion_pago: 'cuenta_corriente',
          moneda: 'USD',
          fecha_vencimiento: null,
          created_at: '',
          updated_at: '',
          proveedor: { id_proveedor: 'prov-1', nombre: 'Prov USD', telefono: null },
          detalle: [
            {
              id_detalle: 'det-1',
              id_tenant: 't-1',
              id_ingreso: 'ing-1',
              id_producto: 'prod-1',
              cantidad: 5,
              costo_unitario: null,
              costo_original_usd: null,
              talle: null,
              created_at: '',
            },
          ],
        }}
        productos={[
          {
            id_producto: 'prod-1',
            id_tenant: 't-1',
            id_categoria: 'cat-1',
            nombre: 'Campera USD',
            sku: 'CAM-0001',
            stock_minimo: 0,
            descripcion: null,
            peso_gramos: null,
            es_nuevo: false,
            activo: true,
            created_at: '',
            updated_at: '',
            categoria: null,
            costo_vigente: null,
            moneda_vigente: null,
            stock_disponible: 5,
            stock_total: 5,
            precio_venta: null,
            id_regla_margen_aplicada: null,
            precio_venta_resuelto_at: null,
            precio_venta_desactualizado: false,
          },
        ]}
        categorias={[]}
        puedeVerCostos={true}
        puedeCargarCostos={true}
      />,
    )

    const input = screen.getByLabelText('Completar costo para Campera USD')
    expect(input.getAttribute('placeholder')).toBe('US$')
    fireEvent.change(input, { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => {
      expect(mockCompletarCostoIngresoAction).toHaveBeenCalledWith({
        idIngreso: 'ing-1',
        moneda: 'USD',
        lineas: [{ idDetalle: 'det-1', costoUnitario: 20 }],
      })
    })

    await waitFor(() => {
      expect(screen.getByText(/US\$\s*20,00\s*\(\$\s*28\.000\)/)).toBeTruthy()
    })
  })
})
