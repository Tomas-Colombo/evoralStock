import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NuevoIngresoView } from './NuevoIngresoView'
import type { CategoriaRow, ProductoConDetalle, ProveedorRow } from '@/lib/types/inventario'

const mockRefresh = vi.fn()
const mockPush = vi.fn()
const mockSuccess = vi.fn()
const mockError = vi.fn()
const mockInfo = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, push: mockPush, back: vi.fn() }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: mockSuccess, error: mockError, info: mockInfo }),
}))

const mockCrearIngresoCompletoAction = vi.fn()
const mockBuscarIngresoPorRemitoAction = vi.fn()
const mockResolverProductoDeCodigoAction = vi.fn()

vi.mock('../../../_actions/ingresos', () => ({
  crearIngresoCompletoAction: (input: unknown) => mockCrearIngresoCompletoAction(input),
  buscarIngresoPorRemitoAction: (input: unknown) => mockBuscarIngresoPorRemitoAction(input),
  parseRemitoPdfAction: vi.fn(),
}))

vi.mock('../../../_actions/productos', () => ({
  resolverProductoDeCodigoAction: (input: unknown) => mockResolverProductoDeCodigoAction(input),
}))

describe('NuevoIngresoView — Selector de moneda y cotización USD', () => {
  const proveedores: ProveedorRow[] = [
    {
      id_proveedor: 'prov-1',
      id_tenant: 't-1',
      nombre: 'Proveedor Central',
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
  const categorias: CategoriaRow[] = [
    {
      id_categoria: 'cat-1',
      id_tenant: 't-1',
      nombre: 'Pantalones',
      descripcion: null,
      talles: ['38', '40'],
      lleva_peso: false,
      activa: true,
      created_at: '',
      updated_at: '',
    },
  ]
  const productos: ProductoConDetalle[] = []
  const cotizacion = { valor: 1550, fechaValor: '2026-11-04', desactualizada: false }

  beforeEach(() => {
    vi.clearAllMocks()
    mockCrearIngresoCompletoAction.mockResolvedValue({
      ok: true,
      data: { id: 'ing-1', itemsGenerados: 2, cotizacionDesactualizada: false },
    })
  })

  it('muestra el selector de moneda y el hint con la cotización oficial al seleccionar USD', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    const selectMoneda = screen.getByLabelText(/moneda del comprobante/i)
    expect(selectMoneda).toBeInTheDocument()

    fireEvent.change(selectMoneda, { target: { value: 'USD' } })
    expect(screen.getByText(/cotización oficial: \$ 1\.550,00/i)).toBeInTheDocument()
  })

  it('avisa cuando quedan 50 unidades sumando las líneas y no deja guardar si se pasa', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )
    const btnAgregar = screen.getByRole('button', { name: /\+ agregar producto/i })
    fireEvent.click(btnAgregar)
    fireEvent.click(btnAgregar)
    const [cantA, cantB] = screen.getAllByLabelText('Cantidad')
    const guardar = screen.getByRole('button', { name: /^guardar$/i })

    fireEvent.change(cantA, { target: { value: '300' } })
    fireEvent.change(cantB, { target: { value: '149' } })
    expect(screen.queryByText(/máximo de 500/i)).toBeNull()

    fireEvent.change(cantB, { target: { value: '150' } })
    expect(screen.getByText(/te quedan 50 unidades/i)).toBeInTheDocument()
    expect(guardar).toBeEnabled()

    fireEvent.change(cantB, { target: { value: '201' } })
    expect(screen.getByText(/te pasaste por 1 /i)).toBeInTheDocument()
    expect(guardar).toBeDisabled()
  })

  it('calcula y muestra el estimado en pesos y el total en USD + ARS', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText(/moneda del comprobante/i), { target: { value: 'USD' } })

    const btnAgregar = screen.getByRole('button', { name: /\+ agregar producto/i })
    fireEvent.click(btnAgregar)

    const inputNombre = screen.getByPlaceholderText('Producto')
    fireEvent.change(inputNombre, { target: { value: 'Pantalón Cargo' } })

    const inputPrecio = screen.getByLabelText(/costo unitario/i)
    fireEvent.change(inputPrecio, { target: { value: '20' } })

    // Estimado por línea (20 * 1550 = 31000)
    expect(screen.getByText(/≈ \$31\.000 ars/i)).toBeInTheDocument()

    // Total en el pie de página
    expect(screen.getByText(/usd 20/i)).toBeInTheDocument()
    expect(screen.getAllByText(/31\.000 ars/i).length).toBeGreaterThanOrEqual(1)
  })

  it('envía moneda USD a crearIngresoCompletoAction y avisa si cotizacionDesactualizada es true', async () => {
    mockCrearIngresoCompletoAction.mockResolvedValue({
      ok: true,
      data: { id: 'ing-1', itemsGenerados: 1, cotizacionDesactualizada: true },
    })

    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={true}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText(/moneda del comprobante/i), { target: { value: 'USD' } })

    const btnAgregar = screen.getByRole('button', { name: /\+ agregar producto/i })
    fireEvent.click(btnAgregar)

    fireEvent.change(screen.getByPlaceholderText('Producto'), {
      target: { value: 'Pantalón Jean' },
    })
    fireEvent.change(screen.getByLabelText(/costo unitario/i), { target: { value: '15' } })

    // Abrir modal de confirmación y confirmar
    const btnGuardar = screen.getByRole('button', { name: 'Guardar' })
    fireEvent.click(btnGuardar)

    const btnConfirmar = screen.getByRole('button', { name: 'Confirmar' })
    fireEvent.click(btnConfirmar)

    await waitFor(() => {
      expect(mockCrearIngresoCompletoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          moneda: 'USD',
          lineas: [
            expect.objectContaining({
              nombre: 'Pantalón Jean',
              costoUnitario: 15,
            }),
          ],
        }),
      )
    })

    await waitFor(() => {
      expect(mockInfo).toHaveBeenCalledWith(
        'Cotización desactualizada',
        expect.stringContaining('La cotización oficial del BCRA no se encuentra al día'),
      )
    })
  })

  it('sin cargar_costos: no muestra moneda ni input de precio, y envía costoUnitario null', async () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    expect(screen.queryByLabelText(/moneda del comprobante/i)).toBeNull()

    const btnAgregar = screen.getByRole('button', { name: /\+ agregar producto/i })
    fireEvent.click(btnAgregar)

    expect(screen.queryByLabelText(/costo unitario/i)).toBeNull()

    fireEvent.change(screen.getByPlaceholderText('Producto'), {
      target: { value: 'Pantalón Cargo' },
    })

    const btnGuardar = screen.getByRole('button', { name: 'Guardar' })
    fireEvent.click(btnGuardar)

    const btnConfirmar = screen.getByRole('button', { name: 'Confirmar' })
    fireEvent.click(btnConfirmar)

    await waitFor(() => {
      expect(mockCrearIngresoCompletoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          moneda: undefined,
          lineas: [
            expect.objectContaining({
              nombre: 'Pantalón Cargo',
              costoUnitario: null,
            }),
          ],
        }),
      )
    })
  })

  it('al quitar la primera de dos filas, la segunda conserva su nombre y talles', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    const btnAgregar = screen.getByRole('button', { name: /\+ agregar producto/i })
    fireEvent.click(btnAgregar)
    fireEvent.click(btnAgregar)

    const inputs = screen.getAllByPlaceholderText('Producto')
    fireEvent.change(inputs[0], { target: { value: 'Pantalón Uno' } })
    fireEvent.change(inputs[1], { target: { value: 'Pantalón Dos' } })

    const cantInputs = screen.getAllByLabelText('Cantidad')
    fireEvent.change(cantInputs[1], { target: { value: '3' } })

    // Abrir talles en la segunda fila y cargar 2 × 38
    const btnsTalles = screen.getAllByRole('button', { name: /cargar talles/i })
    fireEvent.click(btnsTalles[1])
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: '38' } })
    const cants = screen.getAllByLabelText('Cantidad')
    fireEvent.change(cants[cants.length - 1], { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))

    // Quitar la primera fila
    const btnsQuitar = screen.getAllByRole('button', { name: 'Quitar línea' })
    fireEvent.click(btnsQuitar[0])

    expect(screen.getByDisplayValue('Pantalón Dos')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quitar 38' })).toBeInTheDocument()
  })

  it('con un talle pendiente bloquea Listo y Guardar nombrando el producto', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    const btnAgregar = screen.getByRole('button', { name: /\+ agregar producto/i })
    fireEvent.click(btnAgregar)
    fireEvent.click(btnAgregar)

    const inputs = screen.getAllByPlaceholderText('Producto')
    fireEvent.change(inputs[0], { target: { value: 'Pantalón Uno' } })
    fireEvent.change(inputs[1], { target: { value: 'Pantalón Dos' } })

    const btnsTalles = screen.getAllByRole('button', { name: /cargar talles/i })
    fireEvent.click(btnsTalles[1])
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: '38' } })

    expect(screen.getByRole('button', { name: 'Listo' })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Pantalón Dos')

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(mockCrearIngresoCompletoAction).not.toHaveBeenCalled()
  })

  it('elegir talle, vaciar la cantidad de la línea y escribir 5 mantiene el aviso y el bloqueo', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /\+ agregar producto/i }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Pantalón Uno' } })
    fireEvent.click(screen.getByRole('button', { name: /cargar talles/i }))
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: '38' } })

    const inputCant = screen.getAllByLabelText('Cantidad')[0]
    fireEvent.change(inputCant, { target: { value: '' } })
    fireEvent.change(inputCant, { target: { value: '5' } })

    expect(screen.getByRole('status')).toHaveTextContent('Falta agregar 1 × 38.')
    expect(screen.getByRole('button', { name: 'Listo' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(mockCrearIngresoCompletoAction).not.toHaveBeenCalled()
  })

  it('cantidad 3, agregar 2 × 38, elegir 40 y bajar cantidad a 2 quita aviso y bloqueo', async () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={productos}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /\+ agregar producto/i }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Pantalón Uno' } })
    const inputCant = screen.getByLabelText('Cantidad')
    fireEvent.change(inputCant, { target: { value: '3' } })

    fireEvent.click(screen.getByRole('button', { name: /cargar talles/i }))
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: '38' } })
    const cants = screen.getAllByLabelText('Cantidad')
    fireEvent.change(cants[cants.length - 1], { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))

    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: '40' } })
    expect(screen.getByRole('status')).toBeInTheDocument()

    fireEvent.change(inputCant, { target: { value: '2' } })

    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('button', { name: 'Listo' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => {
      expect(mockCrearIngresoCompletoAction).toHaveBeenCalled()
    })
  })

  it('elegir talle y escribir el nombre de un producto existente sin talles quita aviso y bloqueo', async () => {
    const categoriasConSinTalles: CategoriaRow[] = [
      ...categorias,
      {
        id_categoria: 'cat-sin',
        id_tenant: 't-1',
        nombre: 'Accesorios',
        descripcion: null,
        talles: [],
        lleva_peso: false,
        activa: true,
        created_at: '',
        updated_at: '',
      },
    ]
    const prodSinTalles: ProductoConDetalle[] = [
      {
        id_producto: 'p-acc',
        id_tenant: 't-1',
        id_categoria: 'cat-sin',
        sku: 'ACC-1',
        nombre: 'Cinturón Cuero',
        descripcion: null,
        stock_minimo: 0,
        peso_gramos: null,
        activo: true,
        es_nuevo: false,
        precio_venta: 1000,
        precio_venta_resuelto_at: null,
        precio_venta_desactualizado: false,
        costo_vigente: 500,
        moneda_vigente: 'ARS',
        id_regla_margen_aplicada: null,
        created_at: '',
        updated_at: '',
        categoria: { id_categoria: 'cat-sin', nombre: 'Accesorios', lleva_peso: false },
        stock_disponible: 5,
        stock_total: 5,
      },
    ]

    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={prodSinTalles}
        categorias={categoriasConSinTalles}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        cotizacion={cotizacion}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /\+ agregar producto/i }))
    fireEvent.change(screen.getByLabelText('Categoría del producto nuevo'), {
      target: { value: 'cat-1' },
    })
    fireEvent.click(screen.getByRole('button', { name: /cargar talles/i }))
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: '38' } })
    expect(screen.getByRole('status')).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Cinturón Cuero' } })

    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => {
      expect(mockCrearIngresoCompletoAction).toHaveBeenCalled()
    })
  })
})

describe('NuevoIngresoView — facturas por partes', () => {
  const proveedores: ProveedorRow[] = [
    {
      id_proveedor: 'prov-1',
      id_tenant: 't-1',
      nombre: 'Proveedor Central',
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
  const categorias: CategoriaRow[] = [
    {
      id_categoria: 'cat-1',
      id_tenant: 't-1',
      nombre: 'Remeras',
      descripcion: null,
      talles: ['M'],
      lleva_peso: false,
      activa: true,
      created_at: '',
      updated_at: '',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mockCrearIngresoCompletoAction.mockResolvedValue({
      ok: true,
      data: { id: 'ing-parte-2', itemsGenerados: 1, cotizacionDesactualizada: false },
    })
    mockBuscarIngresoPorRemitoAction.mockResolvedValue({
      ok: true,
      data: {
        estado: 'confirmado',
        idIngreso: 'ing-origen-1',
        idProveedor: 'prov-1',
        tipoIngreso: 'compra',
        numeroRemito: 'REM-100',
        siguienteParte: 2,
      },
    })
  })

  it('aceptar "Agregar a esa factura" conserva las líneas y envía agregarAIngreso al guardar', async () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    // Cargar una línea primero
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar producto' }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Remera Lisa' } })

    // Elegir proveedor y salir del campo remito con un número existente
    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-1' } })
    const remitoInput = screen.getByLabelText('Número de remito/factura')
    fireEvent.change(remitoInput, { target: { value: 'REM-100' } })
    fireEvent.blur(remitoInput)

    // Aparece el diálogo de factura existente
    expect(
      await screen.findByText(/Ya existe un ingreso con este número para este proveedor/i),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Agregar a esa factura' }))

    // Conserva la línea cargada y muestra el aviso de parte 2
    expect(screen.getByDisplayValue('Remera Lisa')).toBeInTheDocument()
    expect(screen.getByText(/Agregando a la factura REM-100 · parte 2/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))

    await waitFor(() => {
      expect(mockCrearIngresoCompletoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          agregarAIngreso: 'ing-origen-1',
          numeroRemito: 'REM-100',
        }),
      )
    })
  })

  it('cancelar el diálogo deja el error en el campo remito y Guardar no abre confirmación', async () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '+ Agregar producto' }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Remera Lisa' } })

    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-1' } })
    const remitoInput = screen.getByLabelText('Número de remito/factura')
    fireEvent.change(remitoInput, { target: { value: 'REM-100' } })
    fireEvent.blur(remitoInput)

    await screen.findByRole('button', { name: 'Agregar a esa factura' })
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancelar' }))

    expect(
      screen.getByText('Ya existe un ingreso con este número de remito para este proveedor.'),
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    expect(mockCrearIngresoCompletoAction).not.toHaveBeenCalled()
  })

  it('salir del modo agregar por partes muestra el error en el campo remito', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        agregarAInicial={{
          idIngreso: 'ing-origen-1',
          idProveedor: 'prov-1',
          tipoIngreso: 'compra',
          numeroRemito: 'REM-100',
          siguienteParte: 2,
        }}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    expect(screen.getByText(/Agregando a la factura REM-100 · parte 2/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Salir de este modo' }))

    expect(screen.queryByText(/Agregando a la factura REM-100/i)).toBeNull()
    expect(
      screen.getByText('Ya existe un ingreso con este número de remito para este proveedor.'),
    ).toBeInTheDocument()
  })
})

describe('NuevoIngresoView — permisos separados y consignación sin proveedor', () => {
  const proveedores: ProveedorRow[] = [
    {
      id_proveedor: 'prov-1',
      id_tenant: 't-1',
      nombre: 'Proveedor Central',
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
  const categorias: CategoriaRow[] = [
    {
      id_categoria: 'cat-1',
      id_tenant: 't-1',
      nombre: 'Pantalones',
      descripcion: null,
      talles: ['38', '40'],
      lleva_peso: false,
      activa: true,
      created_at: '',
      updated_at: '',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mockCrearIngresoCompletoAction.mockResolvedValue({
      ok: true,
      data: { id: 'ing-99', itemsGenerados: 1, cotizacionDesactualizada: false },
    })
  })

  it('después de guardar con ver_ingresos navega al detalle del ingreso', async () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        puedeVerIngresos={true}
        backHref="/inventario"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '+ Agregar producto' }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Remera' } })
    fireEvent.change(screen.getByLabelText('Categoría del producto nuevo'), {
      target: { value: 'cat-1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))

    await waitFor(() => {
      expect(mockSuccess).toHaveBeenCalledWith(
        'Ingreso confirmado',
        expect.stringContaining('1 ítems'),
      )
      expect(mockPush).toHaveBeenCalledWith('/inventario/ingresos/ing-99')
    })
  })

  it('después de guardar sin ver_ingresos vuelve a backHref y conserva el toast', async () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        puedeVerIngresos={false}
        backHref="/inventario/productos/p-1/ficha"
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '+ Agregar producto' }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Remera' } })
    fireEvent.change(screen.getByLabelText('Categoría del producto nuevo'), {
      target: { value: 'cat-1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))

    await waitFor(() => {
      expect(mockSuccess).toHaveBeenCalledWith(
        'Ingreso confirmado',
        expect.stringContaining('1 ítems'),
      )
      expect(mockPush).toHaveBeenCalledWith('/inventario/productos/p-1/ficha')
    })
  })

  it('sin ver_ingresos: remito confirmado ofrece Agregar a esa factura; borrador muestra error sin diálogo', async () => {
    mockBuscarIngresoPorRemitoAction.mockResolvedValueOnce({
      ok: true,
      data: {
        estado: 'borrador',
        idIngreso: 'ing-borr',
      },
    })

    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        puedeVerIngresos={false}
      />,
    )

    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-1' } })
    const remitoInput = screen.getByLabelText('Número de remito/factura')
    fireEvent.change(remitoInput, { target: { value: 'BORR-1' } })
    fireEvent.blur(remitoInput)

    expect(
      await screen.findByText('Ya existe un borrador con este número de remito para este proveedor.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Abrir borrador' })).toBeNull()

    mockBuscarIngresoPorRemitoAction.mockResolvedValueOnce({
      ok: true,
      data: {
        estado: 'confirmado',
        idIngreso: 'ing-conf',
        idProveedor: 'prov-1',
        tipoIngreso: 'compra',
        numeroRemito: 'CONF-1',
        siguienteParte: 2,
      },
    })

    fireEvent.change(remitoInput, { target: { value: 'CONF-1' } })
    fireEvent.blur(remitoInput)

    expect(await screen.findByRole('button', { name: 'Agregar a esa factura' })).toBeInTheDocument()
  })

  it('consignación sin proveedor con puedeVerProveedores muestra error en Proveedor y limpia al cambiar', () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra', 'consignacion']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        puedeVerProveedores={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/tipo de ingreso/i), {
      target: { value: 'consignacion' },
    })
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar producto' }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Remera' } })
    fireEvent.change(screen.getByLabelText('Categoría del producto nuevo'), {
      target: { value: 'cat-1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    expect(
      screen.getByText('Elegí un proveedor para cargar en consignación.'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Proveedor')).toHaveAttribute('aria-invalid', 'true')

    fireEvent.change(screen.getByLabelText('Proveedor'), { target: { value: 'prov-1' } })
    expect(screen.queryByText('Elegí un proveedor para cargar en consignación.')).toBeNull()
    expect(screen.getByLabelText('Proveedor')).not.toHaveAttribute('aria-invalid')
  })

  it('consignación sin proveedor sin puedeVerProveedores muestra error en Tipo de ingreso y limpia al cambiar tipo', () => {
    render(
      <NuevoIngresoView
        proveedores={[]}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra', 'consignacion']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
        puedeVerProveedores={false}
      />,
    )

    const selectTipo = screen.getByLabelText(/tipo de ingreso/i)
    fireEvent.change(selectTipo, { target: { value: 'consignacion' } })
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar producto' }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Remera' } })
    fireEvent.change(screen.getByLabelText('Categoría del producto nuevo'), {
      target: { value: 'cat-1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    expect(
      screen.getByText(
        'Tu rol no puede elegir proveedores. Pedile a un administrador que cargue esta consignación.',
      ),
    ).toBeInTheDocument()
    expect(selectTipo).toHaveAttribute('aria-invalid', 'true')

    fireEvent.change(selectTipo, { target: { value: 'compra' } })
    expect(
      screen.queryByText(
        'Tu rol no puede elegir proveedores. Pedile a un administrador que cargue esta consignación.',
      ),
    ).toBeNull()
    expect(selectTipo).not.toHaveAttribute('aria-invalid')
  })

  it('compra sin proveedor sigue permitiendo guardar', async () => {
    render(
      <NuevoIngresoView
        proveedores={proveedores}
        productos={[]}
        categorias={categorias}
        tiposIngreso={['compra', 'consignacion']}
        tiposProveedor={['mayorista']}
        puedeCargarCostos={false}
        cuentaCorrienteHabilitada={false}
        puedeEditarCuentaCorriente={false}
        condicionesProveedor={[]}
        fechaHoyIso="2026-03-10"
      />,
    )

    fireEvent.change(screen.getByLabelText(/tipo de ingreso/i), { target: { value: 'compra' } })
    fireEvent.click(screen.getByRole('button', { name: '+ Agregar producto' }))
    fireEvent.change(screen.getByPlaceholderText('Producto'), { target: { value: 'Remera' } })
    fireEvent.change(screen.getByLabelText('Categoría del producto nuevo'), {
      target: { value: 'cat-1' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))

    await waitFor(() => {
      expect(mockCrearIngresoCompletoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          idProveedor: null,
          tipoIngreso: 'compra',
        }),
      )
    })
  })
})
