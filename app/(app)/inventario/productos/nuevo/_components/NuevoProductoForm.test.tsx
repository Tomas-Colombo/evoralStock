import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NuevoProductoForm } from './NuevoProductoForm'
import type { CategoriaRow, ProveedorRow } from '@/lib/types/inventario'

const mockRefresh = vi.fn()
const mockSuccess = vi.fn()
const mockError = vi.fn()
const mockInfo = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn(), back: vi.fn() }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: mockSuccess, error: mockError, info: mockInfo }),
}))

const mockCreateProductoAction = vi.fn()

vi.mock('../../../_actions/productos', () => ({
  createProductoAction: (input: unknown) => mockCreateProductoAction(input),
}))

describe('NuevoProductoForm — Moneda USD y cotización', () => {
  const categorias: CategoriaRow[] = [
    {
      id_categoria: 'cat-1',
      id_tenant: 't-1',
      nombre: 'Remeras',
      descripcion: null,
      talles: ['S', 'M'],
      lleva_peso: false,
      activa: true,
      created_at: '',
      updated_at: '',
    },
  ]
  const productos: Array<{ nombre: string }> = []
  const proveedores: ProveedorRow[] = []
  const cotizacion = { valor: 1500, fechaValor: '2026-11-04', desactualizada: false }

  beforeEach(() => {
    vi.clearAllMocks()
    mockCreateProductoAction.mockResolvedValue({
      ok: true,
      data: { id: 'p-1', itemsCreados: 0, cotizacionDesactualizada: false },
    })
  })

  it('muestra hint con la cotización y el estimado en ARS al elegir USD', () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        cotizacion={cotizacion}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    const selectMoneda = screen.getByLabelText(/moneda/i)
    fireEvent.change(selectMoneda, { target: { value: 'USD' } })

    const inputCosto = screen.getByLabelText(/costo inicial/i)
    fireEvent.change(inputCosto, { target: { value: '50' } })

    expect(screen.getByText(/cotización oficial: \$ 1\.500,00/i)).toBeInTheDocument()
    expect(screen.getByText(/estimado: \$ 75\.000,00 ars/i)).toBeInTheDocument()
  })

  it('envía la moneda USD y el costo en USD a createProductoAction', async () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        cotizacion={cotizacion}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Verde' } })
    fireEvent.change(screen.getByLabelText(/moneda/i), { target: { value: 'USD' } })
    fireEvent.change(screen.getByLabelText(/costo inicial/i), { target: { value: '30' } })

    const form = screen.getByRole('button', { name: /crear producto/i }).closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockCreateProductoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Remera Verde',
          moneda: 'USD',
          costoInicial: 30,
        }),
      )
    })
  })

  it('muestra aviso si la respuesta indica cotizacionDesactualizada', async () => {
    mockCreateProductoAction.mockResolvedValue({
      ok: true,
      data: { id: 'p-1', itemsCreados: 0, cotizacionDesactualizada: true },
    })

    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        cotizacion={cotizacion}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Amarilla' } })
    fireEvent.change(screen.getByLabelText(/moneda/i), { target: { value: 'USD' } })
    fireEvent.change(screen.getByLabelText(/costo inicial/i), { target: { value: '25' } })

    const form = screen.getByRole('button', { name: /crear producto/i }).closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockInfo).toHaveBeenCalledWith(
        'Cotización desactualizada',
        expect.stringContaining('La cotización oficial del BCRA no se encuentra al día'),
      )
    })
  })

  it('sin cargar_costos: no renderiza inputs de costo ni envía costo a la Action', async () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    expect(screen.queryByLabelText(/costo inicial/i)).toBeNull()
    expect(screen.queryByLabelText(/moneda/i)).toBeNull()

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Sin Costo' } })
    const form = screen.getByRole('button', { name: /crear producto/i }).closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockCreateProductoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Remera Sin Costo',
          costoInicial: null,
        }),
      )
    })
  })

  it('con un talle pendiente bloquea el envío y no llama a createProductoAction', () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Pendiente' } })
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'S' } })

    const btnSubmit = screen.getByRole('button', { name: /crear producto/i })
    expect(btnSubmit).toBeDisabled()
    fireEvent.submit(btnSubmit.closest('form')!)
    expect(mockCreateProductoAction).not.toHaveBeenCalled()
  })

  it('elegir talle y cambiar de categoría quita aviso y bloqueo y vuelve el talle a Sin talle', () => {
    const dosCategorias: CategoriaRow[] = [
      ...categorias,
      {
        id_categoria: 'cat-2',
        id_tenant: 't-1',
        nombre: 'Buzos',
        descripcion: null,
        talles: ['M', 'L'],
        lleva_peso: false,
        activa: true,
        created_at: '',
        updated_at: '',
      },
    ]

    render(
      <NuevoProductoForm
        categorias={dosCategorias}
        productos={productos}
        proveedores={proveedores}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'S' } })
    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /crear producto/i })).toBeDisabled()

    fireEvent.change(screen.getByLabelText(/categoría/i), { target: { value: 'cat-2' } })

    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByLabelText('Talle')).toHaveValue('__sin_talle__')
    expect(screen.getByRole('button', { name: /crear producto/i })).toBeEnabled()
  })
})

describe('NuevoProductoForm — Proveedor y tipo de ingreso', () => {
  const categorias: CategoriaRow[] = [
    {
      id_categoria: 'cat-1',
      id_tenant: 't-1',
      nombre: 'Remeras',
      descripcion: null,
      talles: ['S', 'M'],
      lleva_peso: false,
      activa: true,
      created_at: '',
      updated_at: '',
    },
  ]
  const productos: Array<{ nombre: string }> = []
  const proveedores: ProveedorRow[] = [
    {
      id_proveedor: 'prov-consig',
      id_tenant: 't-1',
      nombre: 'Textil Norte',
      tipo: 'consignatario',
      telefono: null,
      email: null,
      cuit: null,
      dias_rotacion: null,
      notas: null,
      activo: true,
      created_at: '',
      updated_at: '',
    },
    {
      id_proveedor: 'prov-may',
      id_tenant: 't-1',
      nombre: 'Distribuidora Sur',
      tipo: 'mayorista',
      telefono: null,
      email: null,
      cuit: null,
      dias_rotacion: null,
      notas: null,
      activo: true,
      created_at: '',
      updated_at: '',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mockCreateProductoAction.mockResolvedValue({
      ok: true,
      data: { id: 'p-1', itemsCreados: 0, cotizacionDesactualizada: false },
    })
  })

  it('con stock total declarado sin talles exige elegir proveedor o marcar Sin proveedor', () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        consignacionHabilitada={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Nueva' } })
    fireEvent.change(screen.getByLabelText(/stock total inicial/i), { target: { value: '5' } })

    const form = screen.getByRole('button', { name: /crear producto/i }).closest('form')!
    fireEvent.submit(form)

    expect(screen.getByText('Elegí un proveedor o marcá «Sin proveedor».')).toBeInTheDocument()
    expect(mockCreateProductoAction).not.toHaveBeenCalled()
  })

  it('sin stock la elección de proveedor es opcional y envía null', async () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        consignacionHabilitada={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Sin Stock' } })

    const form = screen.getByRole('button', { name: /crear producto/i }).closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockCreateProductoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Remera Sin Stock',
          idProveedor: null,
        }),
      )
    })
  })

  it('con stock y "Sin proveedor" seleccionado envía idProveedor null', async () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        consignacionHabilitada={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Directa' } })
    fireEvent.change(screen.getByLabelText(/stock total inicial/i), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText(/proveedor/i), { target: { value: '__sin_proveedor__' } })

    const form = screen.getByRole('button', { name: /crear producto/i }).closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockCreateProductoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Remera Directa',
          idProveedor: null,
          stock: [{ talle: null, cantidad: 3 }],
        }),
      )
    })
  })

  it('muestra el texto correcto debajo del desplegable según proveedor y capacidad de consignación', () => {
    const { rerender } = render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        consignacionHabilitada={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/proveedor/i), { target: { value: 'prov-consig' } })
    expect(screen.getByText('Entra en consignación: se paga al vender.')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/proveedor/i), { target: { value: 'prov-may' } })
    expect(screen.getByText('Entra como compra.')).toBeInTheDocument()

    rerender(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={proveedores}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        consignacionHabilitada={false}
      />,
    )
    fireEvent.change(screen.getByLabelText(/proveedor/i), { target: { value: 'prov-consig' } })
    expect(screen.getByText('Entra como compra.')).toBeInTheDocument()
  })

  it('con campo oculto (sin proveedores) no exige proveedor aunque haya stock y envía null', async () => {
    render(
      <NuevoProductoForm
        categorias={categorias}
        productos={productos}
        proveedores={[]}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        consignacionHabilitada={true}
      />,
    )

    expect(screen.queryByLabelText(/proveedor/i)).toBeNull()
    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Remera Oculto' } })
    fireEvent.change(screen.getByLabelText(/stock total inicial/i), { target: { value: '4' } })

    const form = screen.getByRole('button', { name: /crear producto/i }).closest('form')!
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockCreateProductoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre: 'Remera Oculto',
          idProveedor: null,
          stock: [{ talle: null, cantidad: 4 }],
        }),
      )
    })
  })
})

describe('NuevoProductoForm — máximo de unidades por carga', () => {
  it('avisa cerca del máximo y bloquea si el stock por talle se pasa', () => {
    const categoria = { id_categoria: 'cat-1', nombre: 'Remeras', talles: ['S', 'M'] } as CategoriaRow
    render(
      <NuevoProductoForm
        categorias={[categoria]}
        productos={[]}
        proveedores={[]}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )
    const crear = screen.getByRole('button', { name: /crear producto/i })
    const agregarTalle = (talle: string, cantidad: string) => {
      fireEvent.change(screen.getByLabelText('Talle'), { target: { value: talle } })
      fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: cantidad } })
      fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    }

    agregarTalle('S', '449')
    expect(screen.queryByText(/máximo de 500/i)).toBeNull()

    agregarTalle('S', '1')
    expect(screen.getByText(/te quedan 50 unidades/i)).toBeInTheDocument()
    expect(crear).toBeEnabled()

    agregarTalle('M', '60')
    expect(screen.getByText(/te pasaste por 10/i)).toBeInTheDocument()
    expect(crear).toBeDisabled()
  })
})
