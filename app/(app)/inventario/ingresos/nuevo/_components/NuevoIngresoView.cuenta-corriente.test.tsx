import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { NuevoIngresoView } from './NuevoIngresoView'
import { buscarIngresoPorRemitoAction } from '../../../_actions/ingresos'
import type { ProveedorCondicionPagoRow } from '@/lib/types/cuenta-corriente'
import type { CategoriaRow, ProductoConDetalle, ProveedorRow } from '@/lib/types/inventario'

const toastInfoMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), back: vi.fn() }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: toastInfoMock }),
}))

vi.mock('../../../_actions/ingresos', () => ({
  crearIngresoCompletoAction: vi.fn(),
  buscarIngresoPorRemitoAction: vi.fn().mockResolvedValue({ ok: true, data: null }),
  parseRemitoPdfAction: vi.fn(),
}))

vi.mock('../../../_actions/productos', () => ({
  resolverProductoDeCodigoAction: vi.fn(),
}))

vi.mock('@/components/inventario/NuevoProveedorModal', () => ({
  NuevoProveedorModal: ({
    open,
    onCreated,
  }: {
    open: boolean
    onCreated: (p: ProveedorRow) => void
  }) =>
    open ? (
      <button
        type="button"
        onClick={() =>
          onCreated({
            id_proveedor: 'prov-nuevo',
            id_tenant: 't-1',
            nombre: 'Proveedor Nuevo',
            tipo: 'mayorista',
            dias_rotacion: null,
            telefono: null,
            email: null,
            cuit: null,
            notas: null,
            activo: true,
            created_at: '',
            updated_at: '',
          })
        }
      >
        Simular crear proveedor
      </button>
    ) : null,
}))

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
  {
    id_proveedor: 'prov-ars',
    id_tenant: 't-1',
    nombre: 'Prov ARS',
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

const categorias: CategoriaRow[] = [
  {
    id_categoria: 'cat-1',
    id_tenant: 't-1',
    nombre: 'Pantalones',
    descripcion: null,
    talles: [],
    lleva_peso: false,
    activa: true,
    created_at: '',
    updated_at: '',
  },
]

const productos: ProductoConDetalle[] = [
  {
    id_producto: 'prod-1',
    id_tenant: 't-1',
    id_categoria: 'cat-1',
    nombre: 'Jean Azul',
    sku: 'PAN-0001',
    stock_minimo: 0,
    descripcion: null,
    peso_gramos: null,
    es_nuevo: false,
    activo: true,
    created_at: '',
    updated_at: '',
    categoria: categorias[0],
    costo_vigente: 15000,
    moneda_vigente: 'ARS',
    stock_disponible: 5,
    stock_total: 5,
    precio_venta: null,
    id_regla_margen_aplicada: null,
    precio_venta_resuelto_at: null,
    precio_venta_desactualizado: false,
  },
]

describe('NuevoIngresoView — cuenta corriente y moneda propuesta', () => {
  it('propone la moneda habitual del proveedor sin pisar una que el usuario ya eligió', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    const selectProv = screen.getByLabelText('Proveedor') as HTMLSelectElement
    const selectMoneda = screen.getByLabelText('Moneda del comprobante') as HTMLSelectElement

    expect(selectMoneda.value).toBe('ARS')

    fireEvent.change(selectProv, { target: { value: 'prov-usd' } })
    expect(selectMoneda.value).toBe('USD')
    expect(screen.queryByLabelText('Condición de pago')).toBeNull()
    expect(screen.getByTestId('condicion-pago-texto').textContent).toBe(
      'Entra en cuenta corriente: vence el 09/04.',
    )

    fireEvent.change(selectMoneda, { target: { value: 'ARS' } })
    fireEvent.change(selectProv, { target: { value: 'prov-ars' } })
    fireEvent.change(selectProv, { target: { value: 'prov-usd' } })
    expect(selectMoneda.value).toBe('ARS')
  })

  it('con paquete apagado no muestra texto ni selector de condición', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={true}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-usd' } })
    expect(screen.queryByTestId('condicion-pago-texto')).toBeNull()
    expect(screen.queryByLabelText('Condición de pago')).toBeNull()
  })

  it('restock con proveedor USD nace con el costo vacío', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        prefill={{
          idProducto: 'prod-1',
          idProveedor: 'prov-usd',
          tipoIngreso: 'compra',
          costoUnitario: 15000,
        }}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    const selectMoneda = screen.getByLabelText('Moneda del comprobante') as HTMLSelectElement
    expect(selectMoneda.value).toBe('USD')
    const inputCosto = screen.getByLabelText(/costo unitario/i) as HTMLInputElement
    expect(inputCosto.value).toBe('')
  })

  it('si ya hay un costo tipeado, elegir proveedor USD conserva la moneda actual', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /\+ agregar producto/i }))
    fireEvent.change(screen.getByLabelText(/costo unitario/i), { target: { value: '5000' } })
    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-usd' } })

    const selectMoneda = screen.getByLabelText('Moneda del comprobante') as HTMLSelectElement
    expect(selectMoneda.value).toBe('ARS')
  })

  it('proveedor creado en el momento no hereda la condición ni moneda del anterior', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-usd' } })
    expect(screen.getByTestId('condicion-pago-texto').textContent).toBe(
      'Entra en cuenta corriente: vence el 09/04.',
    )

    fireEvent.click(screen.getByRole('button', { name: '+ Nuevo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular crear proveedor' }))

    expect((screen.getByLabelText('Moneda del comprobante') as HTMLSelectElement).value).toBe('ARS')
    expect(screen.getByTestId('condicion-pago-texto').textContent).toBe('Entra de contado.')
  })

  it('agregar a factura en USD cuando había costos en ARS: cambia moneda, vacía costos y avisa', async () => {
    toastInfoMock.mockClear()
    vi.mocked(buscarIngresoPorRemitoAction).mockResolvedValueOnce({
      ok: true,
      data: {
        idIngreso: 'ing-1',
        estado: 'confirmado',
        idProveedor: 'prov-ars',
        tipoIngreso: 'compra',
        numeroRemito: 'REM-USD',
        siguienteParte: 2,
        condicionPago: 'cuenta_corriente',
        moneda: 'USD',
        fechaVencimiento: null,
      },
    })

    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /\+ agregar producto/i }))
    const inputCosto = screen.getByLabelText(/costo unitario/i) as HTMLInputElement
    fireEvent.change(inputCosto, { target: { value: '1500' } })
    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-ars' } })
    const inputRemito = screen.getByLabelText(/número de remito\/factura/i)
    fireEvent.change(inputRemito, { target: { value: 'REM-USD' } })
    fireEvent.blur(inputRemito)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Agregar a esa factura' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar a esa factura' }))

    expect((screen.getByLabelText('Moneda del comprobante') as HTMLSelectElement).value).toBe('USD')
    expect((screen.getByLabelText(/costo unitario/i) as HTMLInputElement).value).toBe('')
    expect(toastInfoMock).toHaveBeenCalledWith(
      'Esta factura está en dólares. Volvé a cargar los costos.',
    )
  })

  it('agregar a factura en ARS cuando había costos en USD: cambia moneda, vacía costos y avisa', async () => {
    toastInfoMock.mockClear()
    vi.mocked(buscarIngresoPorRemitoAction).mockResolvedValueOnce({
      ok: true,
      data: {
        idIngreso: 'ing-2',
        estado: 'confirmado',
        idProveedor: 'prov-usd',
        tipoIngreso: 'compra',
        numeroRemito: 'REM-ARS',
        siguienteParte: 2,
        condicionPago: 'cuenta_corriente',
        moneda: 'ARS',
        fechaVencimiento: null,
      },
    })

    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={true}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={condiciones}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-usd' } })
    fireEvent.click(screen.getByRole('button', { name: /\+ agregar producto/i }))
    const inputCosto = screen.getByLabelText(/costo unitario/i) as HTMLInputElement
    fireEvent.change(inputCosto, { target: { value: '20' } })
    const inputRemito = screen.getByLabelText(/número de remito\/factura/i)
    fireEvent.change(inputRemito, { target: { value: 'REM-ARS' } })
    fireEvent.blur(inputRemito)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Agregar a esa factura' })).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar a esa factura' }))

    expect((screen.getByLabelText('Moneda del comprobante') as HTMLSelectElement).value).toBe('ARS')
    expect((screen.getByLabelText(/costo unitario/i) as HTMLInputElement).value).toBe('')
    expect(toastInfoMock).toHaveBeenCalledWith(
      'Esta factura está en pesos. Volvé a cargar los costos.',
    )
  })
})
