import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NuevaReglaForm, type Ref } from './NuevaReglaForm'
import * as actions from '@/app/(app)/precios/_actions/reglas'
import * as preciosActions from '@/lib/precios/actions'
import { mensajeDeError } from '@/lib/errores/mensajes'

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
  }),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({
    success: vi.fn(),
    error: vi.fn(),
  }),
}))

vi.mock('@/app/(app)/precios/_actions/reglas', () => ({
  createReglaAction: vi.fn(),
  resolverProductoDeCodigoAction: vi.fn(),
  costoYPrecioProductoAction: vi.fn().mockResolvedValue({ ok: true, data: { costo: 1000, precio: 2000 } }),
  conflictosReglaMargenAction: vi.fn().mockResolvedValue({ ok: true, data: { conflictos: { pisa: [], laPisan: [] } } }),
}))

vi.mock('@/lib/precios/actions', () => ({
  previsualizarPrecioMargenAction: vi.fn(),
}))

vi.mock('@/components/inventario/QrScanner', () => ({
  QrScanner: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected('QR-CAM-001')}>
      Simular lectura
    </button>
  ),
}))

const PRODUCTOS_FIXTURE: Ref[] = [
  { id: 'prod-1', nombre: 'Remera Algodón', sku: 'REM-001', costo: 1000, precio: 2000 },
  { id: 'prod-2', nombre: 'Jean Clásico', sku: 'JEA-002', costo: 2000, precio: 4000 },
]

describe('NuevaReglaForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('mientras onSuccess está pendiente, el botón sigue deshabilitado y un segundo clic no vuelve a llamar a la action', async () => {
    vi.mocked(actions.createReglaAction).mockResolvedValue({
      ok: true,
      data: { id: 'regla-margen-1' },
    })

    let resolverOnSuccess!: () => void
    const onSuccessPromise = new Promise<void>((resolve) => {
      resolverOnSuccess = resolve
    })
    const onSuccessMock = vi.fn().mockReturnValue(onSuccessPromise)

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={[]}
        puedeVerMargenes={true}
        onSuccess={onSuccessMock}
      />,
    )

    // Completar nombre
    const inputNombre = screen.getByLabelText(/nombre/i)
    fireEvent.change(inputNombre, { target: { value: 'Margen General' } })

    // Seleccionar tipo de regla margen
    const selectTipo = screen.getByLabelText(/tipo de regla/i)
    fireEvent.change(selectTipo, { target: { value: 'margen' } })

    // El alcance arranca vacío: hay que elegirlo
    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'global' } })

    // Completar valor porcentaje (ej. 30%)
    const inputValor = screen.getByLabelText(/porcentaje/i)
    fireEvent.change(inputValor, { target: { value: '30' } })

    const btnCrear = screen.getByRole('button', { name: 'Crear regla' })
    expect(btnCrear).not.toBeDisabled()

    // Primer clic
    fireEvent.click(btnCrear)

    // La acción de crear se llamó
    expect(actions.createReglaAction).toHaveBeenCalledTimes(1)

    // Mientras onSuccess sigue pendiente, el botón debe estar deshabilitado
    expect(btnCrear).toBeDisabled()

    // Segundo clic mientras está pendiente
    fireEvent.click(btnCrear)
    expect(actions.createReglaAction).toHaveBeenCalledTimes(1)

    // Se resuelve onSuccess
    resolverOnSuccess()
  })

  it('alcance producto: elige por nombre y por SKU, y editar el texto limpia la selección', async () => {
    vi.mocked(actions.createReglaAction).mockResolvedValue({
      ok: true,
      data: { id: 'regla-prod-1' },
    })

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Margen prod' } })
    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })
    fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '50' } })

    const buscador = screen.getByRole('combobox', { name: /producto/i })

    // Elegir por nombre
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Remera' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Remera Algodón/ }))
    expect(buscador).toHaveValue('Remera Algodón')

    // Editar el texto limpia la selección (si intenta enviar, pide elegir producto)
    fireEvent.change(buscador, { target: { value: 'Remera X' } })
    fireEvent.click(screen.getByRole('button', { name: 'Crear regla' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí un producto')
    expect(actions.createReglaAction).not.toHaveBeenCalled()

    // Elegir por SKU
    fireEvent.change(buscador, { target: { value: 'JEA-002' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Jean Clásico/ }))
    expect(buscador).toHaveValue('Jean Clásico')

    fireEvent.click(screen.getByRole('button', { name: 'Crear regla' }))
    await waitFor(() => {
      expect(actions.createReglaAction).toHaveBeenCalledWith(
        expect.objectContaining({
          alcance: 'producto',
          id_producto: 'prod-2',
        }),
      )
    })
  })

  it('manda la vigencia con el huso del comercio, no sin zona', async () => {
    vi.mocked(actions.createReglaAction).mockResolvedValue({ ok: true, data: { id: 'r-1' } })
    render(
      <NuevaReglaForm categorias={[]} proveedores={[]} productos={[]} puedeVerMargenes={true} />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Margen' } })
    fireEvent.change(screen.getByLabelText(/tipo de regla/i), { target: { value: 'margen' } })
    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'global' } })
    fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '30' } })
    fireEvent.click(screen.getByLabelText(/vigente desde/i))
    fireEvent.click(screen.getByRole('button', { name: 'Hoy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Crear regla' }))

    await waitFor(() => {
      expect(actions.createReglaAction).toHaveBeenCalledWith(
        expect.objectContaining({
          fecha_inicio: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-03:00$/),
          fecha_hasta: null,
        }),
      )
    })
  })

  it('escanear código elige el producto y muestra mensajes para código inexistente o producto fuera de lista', async () => {
    vi.mocked(actions.resolverProductoDeCodigoAction)
      .mockResolvedValueOnce({ ok: true, data: { idProducto: 'prod-1' } })
      .mockResolvedValueOnce({ ok: false, reason: 'item-not-found' })
      .mockResolvedValueOnce({ ok: true, data: { idProducto: 'prod-inactivo' } })

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })

    // Escaneo exitoso
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))

    await waitFor(() => {
      expect(actions.resolverProductoDeCodigoAction).toHaveBeenCalledWith({ codigo: 'QR-CAM-001' })
      expect(screen.getByRole('combobox', { name: /producto/i })).toHaveValue('Remera Algodón')
    })

    // Código inexistente
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(mensajeDeError('item-not-found'))
    })

    // Producto fuera de la lista (ej. inactivo)
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        mensajeDeError('producto-no-disponible-regla'),
      )
    })
  })

  it('no anida formularios: Enter en el buscador NO crea la regla, Enter en nombre SÍ la envía', async () => {
    vi.mocked(actions.resolverProductoDeCodigoAction).mockResolvedValue({
      ok: true,
      data: { idProducto: 'prod-1' },
    })
    vi.mocked(actions.createReglaAction).mockResolvedValue({
      ok: true,
      data: { id: 'regla-enter-1' },
    })

    const { container } = render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })

    // Verificar que ningún <form> está dentro de otro <form>
    const forms = Array.from(container.querySelectorAll('form'))
    expect(forms.length).toBe(2)
    for (const f of forms) {
      expect(f.parentElement?.closest('form')).toBeNull()
    }

    // Completar nombre y porcentaje
    const inputNombre = screen.getByLabelText(/nombre/i)
    fireEvent.change(inputNombre, { target: { value: 'Regla Enter' } })
    fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '20' } })

    // Enter en el buscador (sin sugerencias) resuelve el código pero NO crea la regla
    const buscador = screen.getByRole('combobox', { name: /producto/i })
    fireEvent.change(buscador, { target: { value: 'QR-SIN-SUGERENCIAS' } })
    fireEvent.submit(buscador.closest('form')!)

    await waitFor(() => {
      expect(actions.resolverProductoDeCodigoAction).toHaveBeenCalledWith({
        codigo: 'QR-SIN-SUGERENCIAS',
      })
      expect(buscador).toHaveValue('Remera Algodón')
    })
    expect(actions.createReglaAction).not.toHaveBeenCalled()

    // Enter / submit desde el form de la regla (por ejemplo desde Nombre) SÍ la envía
    const formRegla = document.getElementById(inputNombre.getAttribute('form')!) as HTMLFormElement
    expect(formRegla).not.toBeNull()
    fireEvent.submit(formRegla)

    await waitFor(() => {
      expect(actions.createReglaAction).toHaveBeenCalledTimes(1)
    })
  })

  it('segundo Enter en el buscador con producto elegido conserva el producto y no llama a la action', () => {
    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })

    const buscador = screen.getByRole('combobox', { name: /producto/i })
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Remera' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Remera Algodón/ }))
    expect(buscador).toHaveValue('Remera Algodón')

    // Con la lista cerrada y el producto ya elegido, Enter en el buscador no resuelve el nombre como código
    fireEvent.submit(buscador.closest('form')!)

    expect(actions.resolverProductoDeCodigoAction).not.toHaveBeenCalled()
    expect(buscador).toHaveValue('Remera Algodón')
  })

  it('promesa rechazada muestra error-desconocido y vuelve a habilitar el buscador', async () => {
    vi.mocked(actions.resolverProductoDeCodigoAction).mockRejectedValueOnce(
      new Error('Network failure'),
    )

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })

    const buscador = screen.getByRole('combobox', { name: /producto/i })
    fireEvent.change(buscador, { target: { value: 'QR-FALLA' } })
    fireEvent.submit(buscador.closest('form')!)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(mensajeDeError('error-desconocido'))
    })
    expect(buscador).not.toBeDisabled()
    expect(buscador).toHaveValue('QR-FALLA')
  })

  it('con A elegido y escaneo de B pendiente, Crear regla pide elegir producto y no crea nada; al resolver queda B', async () => {
    let resolverB!: (v: { ok: true; data: { idProducto: string } }) => void
    vi.mocked(actions.resolverProductoDeCodigoAction).mockReturnValueOnce(
      new Promise((resolve) => {
        resolverB = resolve
      }),
    )

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Regla B' } })
    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })
    fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '15' } })

    // Elegir A primero
    const buscador = screen.getByRole('combobox', { name: /producto/i })
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Remera' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Remera Algodón/ }))
    expect(buscador).toHaveValue('Remera Algodón')

    // Iniciar escaneo de B con la cámara (queda pendiente)
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))

    expect(buscador).toBeDisabled()
    expect(buscador).toHaveValue('QR-CAM-001')

    // Intentar crear mientras resuelve: pide elegir producto y no crea nada
    fireEvent.click(screen.getByRole('button', { name: 'Crear regla' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí un producto')
    expect(actions.createReglaAction).not.toHaveBeenCalled()

    // Resuelve B
    resolverB({ ok: true, data: { idProducto: 'prod-2' } })
    await waitFor(() => {
      expect(buscador).not.toBeDisabled()
      expect(buscador).toHaveValue('Jean Clásico')
    })
  })

  it('ignora una respuesta vieja si mientras tanto se cambió el alcance', async () => {
    let resolverViejo!: (v: { ok: true; data: { idProducto: string } }) => void
    vi.mocked(actions.resolverProductoDeCodigoAction).mockReturnValueOnce(
      new Promise((resolve) => {
        resolverViejo = resolve
      }),
    )

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
      />,
    )

    const selectAlcance = screen.getByLabelText(/alcance/i)
    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Regla alcance' } })
    fireEvent.change(selectAlcance, { target: { value: 'producto' } })
    fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '25' } })

    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))

    // Cambiar alcance antes de que resuelva
    fireEvent.change(selectAlcance, { target: { value: 'global' } })

    // Esperar a que la promesa se procese antes de volver al alcance producto y afirmar
    await act(async () => {
      resolverViejo({ ok: true, data: { idProducto: 'prod-1' } })
    })

    // Volver a producto: no debe haber quedado seleccionado ni escrito el producto viejo
    fireEvent.change(selectAlcance, { target: { value: 'producto' } })
    const buscador = screen.getByRole('combobox', { name: /producto/i })
    expect(buscador).toHaveValue('')
    expect(buscador).not.toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Crear regla' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí un producto')
    expect(actions.createReglaAction).not.toHaveBeenCalled()
  })

  it('margen pide ejemplo $ 1.000 y vista previa con debounce, descarta respuestas viejas y no consulta sin costo', async () => {
    vi.useFakeTimers()
    try {
      let resolverVieja!: (v: { ok: true; data: { precio: number | null } }) => void
      vi.mocked(preciosActions.previsualizarPrecioMargenAction)
        .mockReturnValueOnce(
          new Promise((r) => {
            resolverVieja = r
          }),
        )
        .mockResolvedValueOnce({ ok: true, data: { precio: 1500 } })

      render(
        <NuevaReglaForm
          categorias={[]}
          proveedores={[]}
          productos={[
            ...PRODUCTOS_FIXTURE,
            { id: 'prod-sin-costo', nombre: 'Sin Costo', sku: 'SC-1', costo: null, precio: 2000 },
          ]}
          puedeVerMargenes={true}
        />,
      )

      fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'global' } })
      fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '30' } })
      expect(preciosActions.previsualizarPrecioMargenAction).not.toHaveBeenCalled()

      await act(async () => {
        vi.advanceTimersByTime(250)
      })
      expect(preciosActions.previsualizarPrecioMargenAction).toHaveBeenCalledWith({
        costo: 1000,
        tipoValor: 'porcentaje',
        valor: 0.3,
      })

      fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '50' } })
      await act(async () => {
        vi.advanceTimersByTime(250)
      })

      await act(async () => {
        resolverVieja({ ok: true, data: { precio: 1300 } })
      })
      expect(screen.getByText(/1\.500/)).toBeInTheDocument()
      expect(screen.queryByText(/1\.300/)).not.toBeInTheDocument()

      vi.mocked(preciosActions.previsualizarPrecioMargenAction).mockClear()
      fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })
      const buscador = screen.getByRole('combobox', { name: /producto/i })
      fireEvent.focus(buscador)
      fireEvent.change(buscador, { target: { value: 'Sin Costo' } })
      fireEvent.mouseDown(screen.getByRole('option', { name: /Sin Costo/ }))
      fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '60' } })

      await act(async () => {
        vi.advanceTimersByTime(250)
      })
      expect(preciosActions.previsualizarPrecioMargenAction).toHaveBeenCalledTimes(1)
      expect(preciosActions.previsualizarPrecioMargenAction).toHaveBeenCalledWith({
        costo: 1000,
        tipoValor: 'porcentaje',
        valor: 0.6,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('margen acepta porcentajes mayores a 500 y los guarda como fracción', async () => {
    vi.mocked(actions.createReglaAction).mockResolvedValue({ ok: true, data: { id: 'r-1' } })
    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={PRODUCTOS_FIXTURE}
        puedeVerMargenes={true}
        onSuccess={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByLabelText(/^nombre/i), { target: { value: 'Margen alto' } })
    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'global' } })
    fireEvent.change(screen.getByLabelText(/porcentaje/i), { target: { value: '1900' } })
    fireEvent.click(screen.getByRole('button', { name: /crear regla/i }))

    await waitFor(() =>
      expect(actions.createReglaAction).toHaveBeenCalledWith(
        expect.objectContaining({ tipo_valor: 'porcentaje', valor: 19 }),
      ),
    )
  })

  it('margen por producto ofrece Precio fijo (aun sin costo), avisa si vende a pérdida y descuento conserva Precio final', async () => {
    vi.mocked(actions.createReglaAction).mockResolvedValue({
      ok: true,
      data: { id: 'regla-fijo-1' },
    })
    const productosTest: Ref[] = [
      { id: 'prod-con', nombre: 'Con Costo', sku: 'CC-1', costo: 10000, precio: 20000 },
      { id: 'prod-sin', nombre: 'Sin Costo', sku: 'SC-1', costo: null, precio: null },
    ]

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={productosTest}
        puedeVerMargenes={true}
        onSuccess={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByLabelText(/nombre/i), { target: { value: 'Fijo test' } })
    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })

    const buscador = screen.getByRole('combobox', { name: /producto/i })
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Sin Costo' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Sin Costo/ }))

    const selectTv = screen.getByLabelText(/tipo de valor/i)
    expect(screen.getByRole('option', { name: 'Precio fijo' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Precio final' })).not.toBeInTheDocument()

    fireEvent.change(selectTv, { target: { value: 'precio_fijo' } })
    expect(screen.getByText('No cambia aunque cambie el costo.')).toBeInTheDocument()
    expect(screen.getByText('Si el producto no tiene costo, se aplica cuando lo cargues.')).toBeInTheDocument()

    // Cambiar a producto con costo y poner precio menor al costo: avisa pérdida y deja guardar
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'Con Costo' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Con Costo/ }))

    fireEvent.change(screen.getByLabelText(/precio fijo/i), { target: { value: '8000' } })
    expect(screen.getByText(/se vende a pérdida/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Crear regla' }))
    await waitFor(() => {
      expect(actions.createReglaAction).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo_regla: 'margen',
          tipo_valor: 'precio_fijo',
          valor: 8000,
          alcance: 'producto',
          id_producto: 'prod-con',
        }),
      )
    })

    // En descuento por producto sigue "Precio final"
    fireEvent.change(screen.getByLabelText(/tipo de regla/i), { target: { value: 'descuento' } })
    expect(screen.getByRole('option', { name: 'Precio final' })).toBeInTheDocument()
  })

  it('mientras carga el costo del producto no muestra que no tiene costo, y si falla muestra mensajeDeError y Reintentar', async () => {
    let resolverProd!: (v: { ok: false; reason: string }) => void
    vi.mocked(actions.costoYPrecioProductoAction).mockImplementationOnce(
      () => new Promise<{ ok: false; reason: string }>((r) => { resolverProd = r }),
    )

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={[{ id: 'prod-lazy', nombre: 'Campera', sku: 'CAM-1' }]}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'producto' } })
    fireEvent.change(screen.getByLabelText(/producto/i), { target: { value: 'Campera' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Campera/ }))

    expect(screen.getByText('Cargando costo y precio…')).toBeInTheDocument()
    expect(screen.queryByText(/no tiene costo vigente/i)).not.toBeInTheDocument()

    await act(async () => {
      resolverProd({ ok: false, reason: 'no-permission' })
    })

    await waitFor(() => {
      expect(screen.getByText(mensajeDeError('no-permission'))).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Crear regla' })).not.toBeDisabled()

    vi.mocked(actions.costoYPrecioProductoAction).mockResolvedValueOnce({
      ok: true,
      data: { costo: 5000, precio: 10000 },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => {
      expect(screen.getByText('Costo vigente')).toBeInTheDocument()
    })
  })

  it('si falla conflictosReglaMargenAction (incl. error de red) muestra mensajeDeError, Reintentar y deja Crear regla habilitado', async () => {
    vi.mocked(actions.conflictosReglaMargenAction).mockRejectedValueOnce(new Error('network'))

    render(
      <NuevaReglaForm
        categorias={[]}
        proveedores={[]}
        productos={[]}
        puedeVerMargenes={true}
      />,
    )

    fireEvent.change(screen.getByLabelText(/alcance/i), { target: { value: 'global' } })

    await waitFor(() => {
      expect(screen.getByText(mensajeDeError('error-desconocido'))).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Crear regla' })).not.toBeDisabled()

    vi.mocked(actions.conflictosReglaMargenAction).mockResolvedValueOnce({
      ok: true,
      data: { conflictos: { pisa: [], laPisan: [] } },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => {
      expect(screen.getByText('No reemplaza a ninguna regla de margen vigente.')).toBeInTheDocument()
    })
  })
})
