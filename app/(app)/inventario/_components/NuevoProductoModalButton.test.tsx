// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NuevoProductoModalButton } from './NuevoProductoModalButton'
import type { ProveedorCondicionPagoRow } from '@/lib/types/cuenta-corriente'
import type { CategoriaRow, ProveedorRow } from '@/lib/types/inventario'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}))

vi.mock('../_actions/productos', () => ({
  createProductoAction: vi.fn(),
  leerCotizacionVigenteAction: vi.fn().mockResolvedValue({ ok: true, data: null }),
}))

afterEach(() => cleanup())

const categorias: CategoriaRow[] = [
  {
    id_categoria: 'cat-1',
    id_tenant: 't-1',
    nombre: 'Remeras',
    descripcion: null,
    talles: [],
    lleva_peso: false,
    activa: true,
    created_at: '',
    updated_at: '',
  },
]

const proveedores: ProveedorRow[] = [
  {
    id_proveedor: 'prov-usd',
    id_tenant: 't-1',
    nombre: 'Prov USD',
    tipo: 'mayorista',
    dias_rotacion: null,
    telefono: null,
    email: null,
    cuit: null,
    notas: null,
    activo: true,
    created_at: '',
    updated_at: '',
  },
]

const condiciones: ProveedorCondicionPagoRow[] = [
  {
    id_proveedor: 'prov-usd',
    id_tenant: 't-1',
    condicion_pago: 'cuenta_corriente',
    plazo_dias: 30,
    moneda: 'USD',
    updated_at: '',
  },
]

describe('NuevoProductoModalButton — cuenta corriente y moneda propuesta', () => {
  it('modal de Nuevo producto recibe y usa la condición y la moneda del proveedor', () => {
    render(
      <NuevoProductoModalButton
        categorias={categorias}
        productos={[]}
        proveedores={proveedores}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Nuevo producto' }))
    fireEvent.change(screen.getByLabelText('Stock total inicial (opcional)'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-usd' } })

    expect((screen.getByLabelText('Moneda') as HTMLSelectElement).value).toBe('USD')
    expect(screen.getByTestId('condicion-pago-texto').textContent).toBe(
      'Entra en cuenta corriente: vence el 09/04.',
    )
  })

  it('si ya hay costo inicial tipeado, elegir proveedor USD conserva la moneda actual', () => {
    render(
      <NuevoProductoModalButton
        categorias={categorias}
        productos={[]}
        proveedores={proveedores}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Nuevo producto' }))
    fireEvent.change(screen.getByLabelText('Costo inicial'), { target: { value: '2500' } })
    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-usd' } })

    expect((screen.getByLabelText('Moneda') as HTMLSelectElement).value).toBe('ARS')
  })
})
