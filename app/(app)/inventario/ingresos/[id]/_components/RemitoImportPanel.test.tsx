import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RemitoImportPanel } from './RemitoImportPanel'
import type { CategoriaRow, ProductoConDetalle } from '@/lib/types/inventario'

const mockSuccess = vi.fn()
const mockError = vi.fn()
const mockInfo = vi.fn()

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: mockSuccess, error: mockError, info: mockInfo }),
}))

const mockImportarRemitoAction = vi.fn()
const mockParseRemitoPdfAction = vi.fn()
const mockResolverProductoDeCodigoAction = vi.fn()

vi.mock('../../../_actions/ingresos', () => ({
  importarRemitoAction: (input: unknown) => mockImportarRemitoAction(input),
  parseRemitoPdfAction: (input: unknown) => mockParseRemitoPdfAction(input),
}))

vi.mock('../../../_actions/productos', () => ({
  resolverProductoDeCodigoAction: (input: unknown) => mockResolverProductoDeCodigoAction(input),
}))

describe('RemitoImportPanel — Selector de moneda y cotización USD', () => {
  const productos: ProductoConDetalle[] = []
  const categorias: CategoriaRow[] = [
    {
      id_categoria: 'cat-1',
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
  const cotizacion = { valor: 1500, fechaValor: '2026-11-04', desactualizada: false }
  const mockOnImported = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mockParseRemitoPdfAction.mockResolvedValue({
      ok: true,
      data: {
        lineas: [{ nombre: 'Buzo Canguro', cantidad: 10, costoUnitario: 40 }],
        advertencias: [],
      },
    })
    mockImportarRemitoAction.mockResolvedValue({
      ok: true,
      data: {
        creados: 1,
        vinculados: 0,
        detalles: [],
        cotizacionDesactualizada: false,
      },
    })
  })

  async function abrirPanelConPdf(puedeCargarCostos = true) {
    render(
      <RemitoImportPanel
        idIngreso="ing-1"
        productos={productos}
        categorias={categorias}
        cotizacion={cotizacion}
        onImported={mockOnImported}
        puedeCargarCostos={puedeCargarCostos}
      />,
    )

    const file = new File(['dummy'], 'remito.pdf', { type: 'application/pdf' })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [file] } })

    // Leer el PDF y el import comparten la misma transición: las filas se pintan
    // antes de que `pending` vuelva a false, y bajo carga el botón seguía en
    // «Importando…». Esperar al botón listo, no solo a las filas.
    await waitFor(() => {
      expect(screen.getByDisplayValue('Buzo Canguro')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /importar \d+ línea\(s\)/i })).toBeEnabled()
    })
  }

  it('un PDF que se pasa del máximo avisa y bloquea hasta bajar la cantidad', async () => {
    await abrirPanelConPdf(true)
    const importar = screen.getByRole('button', { name: /importar 1 línea/i })

    const file = new File(['dummy'], 'remito2.pdf', { type: 'application/pdf' })
    mockParseRemitoPdfAction.mockResolvedValueOnce({
      ok: true,
      data: { lineas: [{ nombre: 'Buzo Grande', cantidad: 700, costoUnitario: 40 }], advertencias: [] },
    })
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } })

    expect(await screen.findByText(/te pasaste por/i)).toBeInTheDocument()
    expect(importar).toBeDisabled()

    const cantidades = screen.getAllByLabelText('Cantidad')
    fireEvent.change(cantidades[cantidades.length - 1], { target: { value: '40' } })
    expect(screen.queryByText(/te pasaste por/i)).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: /importar \d+ línea/i })).toBeEnabled())
  })

  it('permite seleccionar moneda USD y muestra cotización oficial y total estimado en pesos', async () => {
    await abrirPanelConPdf(true)

    const selectMoneda = screen.getByLabelText(/moneda del remito/i)
    fireEvent.change(selectMoneda, { target: { value: 'USD' } })

    expect(screen.getByText(/cotización oficial: \$ 1\.500,00/i)).toBeInTheDocument()
    // 10 unidades * 40 USD = 400 USD * 1500 = 600.000 ARS
    expect(screen.getAllByText(/600\.000 ars/i).length).toBeGreaterThanOrEqual(1)
  })

  it('envía moneda USD a importarRemitoAction y avisa si cotizacionDesactualizada es true', async () => {
    mockImportarRemitoAction.mockResolvedValue({
      ok: true,
      data: {
        creados: 1,
        vinculados: 0,
        detalles: [],
        cotizacionDesactualizada: true,
      },
    })

    await abrirPanelConPdf(true)

    const selectMoneda = screen.getByLabelText(/moneda del remito/i)
    fireEvent.change(selectMoneda, { target: { value: 'USD' } })

    const btnImportar = screen.getByRole('button', { name: /importar 1 línea\(s\)/i })
    fireEvent.click(btnImportar)

    await waitFor(() => {
      expect(mockImportarRemitoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          idIngreso: 'ing-1',
          moneda: 'USD',
          lineas: [
            expect.objectContaining({
              nombre: 'Buzo Canguro',
              cantidad: 10,
              costoUnitario: 40,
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

  it('sin cargar_costos: no renderiza selector de moneda ni inputs de costo, y envía costoUnitario null', async () => {
    await abrirPanelConPdf(false)

    expect(screen.queryByLabelText(/moneda del remito/i)).toBeNull()
    expect(screen.queryByLabelText(/costo unitario/i)).toBeNull()

    const btnImportar = screen.getByRole('button', { name: /importar 1 línea\(s\)/i })
    fireEvent.click(btnImportar)

    await waitFor(() => {
      expect(mockImportarRemitoAction).toHaveBeenCalledWith(
        expect.objectContaining({
          idIngreso: 'ing-1',
          moneda: undefined,
          lineas: [
            expect.objectContaining({
              nombre: 'Buzo Canguro',
              cantidad: 10,
              costoUnitario: null,
            }),
          ],
        }),
      )
    })
  })

  it('al quitar la primera de dos filas, la segunda conserva su nombre y talles', async () => {
    mockParseRemitoPdfAction.mockResolvedValue({
      ok: true,
      data: {
        lineas: [
          { nombre: 'Buzo Uno', cantidad: 4, costoUnitario: 20 },
          { nombre: 'Buzo Dos', cantidad: 5, costoUnitario: 30 },
        ],
        advertencias: [],
      },
    })

    render(
      <RemitoImportPanel
        idIngreso="ing-1"
        productos={productos}
        categorias={categorias}
        cotizacion={cotizacion}
        onImported={mockOnImported}
        puedeCargarCostos={false}
      />,
    )

    const file = new File(['dummy'], 'remito.pdf', { type: 'application/pdf' })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByDisplayValue('Buzo Dos')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /importar 2 línea\(s\)/i })).toBeEnabled()
    })

    const btnsTalles = screen.getAllByRole('button', { name: /cargar talles/i })
    fireEvent.click(btnsTalles[1])
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'M' } })
    const cants = screen.getAllByLabelText('Cantidad')
    fireEvent.change(cants[cants.length - 1], { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))

    const btnsQuitar = screen.getAllByRole('button', { name: 'Quitar línea' })
    fireEvent.click(btnsQuitar[0])

    expect(screen.getByDisplayValue('Buzo Dos')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Quitar M' })).toBeInTheDocument()
  })

  it('con un talle pendiente bloquea Listo e Importar nombrando el producto', async () => {
    mockParseRemitoPdfAction.mockResolvedValue({
      ok: true,
      data: {
        lineas: [
          { nombre: 'Buzo Uno', cantidad: 4, costoUnitario: 20 },
          { nombre: 'Buzo Dos', cantidad: 5, costoUnitario: 30 },
        ],
        advertencias: [],
      },
    })

    render(
      <RemitoImportPanel
        idIngreso="ing-1"
        productos={productos}
        categorias={categorias}
        cotizacion={cotizacion}
        onImported={mockOnImported}
        puedeCargarCostos={false}
      />,
    )

    const file = new File(['dummy'], 'remito.pdf', { type: 'application/pdf' })
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByDisplayValue('Buzo Dos')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /importar 2 línea\(s\)/i })).toBeEnabled()
    })

    const btnsTalles = screen.getAllByRole('button', { name: /cargar talles/i })
    fireEvent.click(btnsTalles[1])
    fireEvent.change(screen.getByLabelText('Talle'), { target: { value: 'M' } })

    expect(screen.getByRole('button', { name: 'Listo' })).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('Buzo Dos')

    fireEvent.click(screen.getByRole('button', { name: /importar 2 línea\(s\)/i }))
    expect(mockImportarRemitoAction).not.toHaveBeenCalled()
  })
})
