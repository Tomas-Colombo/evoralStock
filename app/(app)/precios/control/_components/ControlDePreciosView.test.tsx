import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ControlDePreciosView } from './ControlDePreciosView'
import type { ControlPreciosRow } from '@/lib/types/precios'

const mockRefresh = vi.fn()
const mockPush = vi.fn()
const mockSuccess = vi.fn()
const mockError = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh, push: mockPush }),
  usePathname: () => '/precios/control',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: mockSuccess, error: mockError }),
}))

vi.mock('@/components/inventario/QrScanner', () => ({
  QrScanner: () => null,
}))

const mockPrevisualizarRevaluacionUsdAction = vi.fn()
const mockRevaluarCostosUsdAction = vi.fn()
const mockResumenAplicar = vi.fn()
const mockAplicarFiltrados = vi.fn()

vi.mock('../../cotizacion/actions', () => ({
  previsualizarRevaluacionUsdAction: () => mockPrevisualizarRevaluacionUsdAction(),
  revaluarCostosUsdAction: (input: unknown) => mockRevaluarCostosUsdAction(input),
}))

vi.mock('@/app/(app)/precios/_actions/reglas', () => ({
  recalcularPrecioAction: vi.fn(),
  recalcularBatchAction: vi.fn(),
  resumenAplicarPreciosFiltradosAction: (input: unknown) => mockResumenAplicar(input),
  aplicarPreciosFiltradosAction: (input: unknown) => mockAplicarFiltrados(input),
}))

const baseRow: ControlPreciosRow = {
  id_producto: 'p-1',
  id_categoria: 'cat-1',
  nombre: 'Remera Lisa',
  sku: 'REM-001',
  categoria_nombre: 'Remeras',
  costo_vigente: 15000,
  precio_venta: 25000,
  precio_venta_resuelto_at: null,
  precio_venta_desactualizado: false,
  regla_margen_nombre: 'Margen 50%',
  id_regla_margen_resuelta: 'r-1',
  precio_proyectado: 25000,
  diferencia_pct: 0,
  estado: 'calculado',
  motivo: null,
  tipo: 'nada',
}

describe('ControlDePreciosView — Revaluación USD', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockPrevisualizarRevaluacionUsdAction.mockResolvedValue({
      ok: true,
      data: {
        costos_cambian: 5,
        precios_suben: 3,
        precios_bajan: 1,
        con_precio_fijo: 1,
        sin_regla: 0,
        debajo_del_costo: 0,
        omitidos: 2,
        cotizacion: 1200,
        huella: 'huella-usd-1',
      },
    })
    mockRevaluarCostosUsdAction.mockResolvedValue({
      ok: true,
      data: { revaluados: 3, sin_cambios: 1, omitidos_sin_original: 2 },
    })
  })

  it('oculta el botón de revaluación si canRevaluar es false', () => {
    render(
      <ControlDePreciosView
        rows={[baseRow]}
        total={1}
        pagina={1}
        canRevaluar={false}
        cantidadUsd={5}
        puedeVerCostos={true}
      />,
    )
    expect(
      screen.queryByRole('button', { name: /actualizar por el dólar/i }),
    ).not.toBeInTheDocument()
  })

  it('muestra el botón si canRevaluar es true y abre el diálogo con las 7 cifras y la casilla tildada', async () => {
    render(
      <ControlDePreciosView
        rows={[baseRow]}
        total={1}
        pagina={1}
        canRevaluar={true}
        cantidadUsd={5}
        puedeVerCostos={true}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /actualizar por el dólar/i }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Costos que cambian')).toBeInTheDocument()
    })
    expect(screen.getByText('Precios que suben')).toBeInTheDocument()
    expect(screen.getByText('Precios que bajan')).toBeInTheDocument()
    expect(screen.getByText('Con precio fijo')).toBeInTheDocument()
    expect(screen.getByText('Sin regla', { selector: 'dt' })).toBeInTheDocument()
    expect(screen.getByText('Quedarían debajo del costo')).toBeInTheDocument()
    expect(screen.getByText('Omitidos sin USD original')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /actualizar precio de venta/i })).toBeChecked()
  })

  it('oculta la columna de costo si puedeVerCostos es false', () => {
    render(
      <ControlDePreciosView
        rows={[{ ...baseRow, costo_vigente: null, precio_proyectado: null }]}
        total={1}
        pagina={1}
        puedeVerCostos={false}
        puedeVerMargenes={true}
      />,
    )
    expect(screen.queryByRole('columnheader', { name: 'Costo' })).not.toBeInTheDocument()
  })

  it('oculta las columnas de regla, precio proyectado y margen si puedeVerMargenes es false', () => {
    render(
      <ControlDePreciosView
        rows={[{ ...baseRow, regla_margen_nombre: null, precio_proyectado: null, diferencia_pct: null }]}
        total={1}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={false}
      />,
    )
    expect(screen.queryByRole('columnheader', { name: 'Regla margen' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Precio proyectado' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Δ%' })).not.toBeInTheDocument()
  })
})

describe('ControlDePreciosView — Bandeja paginada y Aplicar a todos', () => {
  const rowsAgrupadas: ControlPreciosRow[] = [
    {
      ...baseRow,
      id_producto: 'p-1',
      id_categoria: 'cat-pantalones',
      categoria_nombre: 'Pantalones',
      nombre: 'Jean Clásico',
      sku: 'JEA-001',
      motivo: 'cambio',
      tipo: 'pendiente',
    },
    {
      ...baseRow,
      id_producto: 'p-2',
      id_categoria: 'cat-remeras',
      categoria_nombre: 'Remeras',
      nombre: 'Remera Lisa',
      sku: 'REM-001',
      motivo: 'regla-empezo',
      tipo: 'pendiente',
    },
    {
      ...baseRow,
      id_producto: 'p-3',
      id_categoria: null,
      categoria_nombre: null,
      nombre: 'Accesorio Genérico',
      sku: null,
      motivo: 'sin-precio',
      tipo: 'pendiente',
      precio_venta: null,
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    mockResumenAplicar.mockResolvedValue({
      ok: true,
      data: {
        total_pendientes: 3,
        suben: 2,
        bajan: 0,
        primer_precio: 1,
        sin_cambio_regla_o_costo: 0,
        huella: 'huella-1',
      },
    })
    mockAplicarFiltrados.mockResolvedValue({
      ok: true,
      data: { aplicados: 3 },
    })
  })

  it('renderiza grupos con encabezado Nombre (N) y "Sin categoría" al final', () => {
    render(
      <ControlDePreciosView
        rows={rowsAgrupadas}
        total={3}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )

    const encabezados = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(encabezados).toEqual(['Pantalones (1)', 'Remeras (1)', 'Sin categoría (1)'])
  })

  it('muestra dos estados vacíos distintos: nada pendiente vs nada coincide', () => {
    const { rerender } = render(
      <ControlDePreciosView
        rows={[]}
        total={0}
        pagina={1}
        filtro="pendientes"
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )
    expect(screen.getByText('No hay precios pendientes.')).toBeInTheDocument()

    rerender(
      <ControlDePreciosView
        rows={[]}
        total={0}
        pagina={1}
        q="inexistente"
        filtro="pendientes"
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )
    expect(screen.getByText('Nada coincide con los filtros actuales.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Limpiar filtros' })).toBeInTheDocument()
  })

  it('limpia la selección al cambiar de página o de filtro', () => {
    const { rerender } = render(
      <ControlDePreciosView
        rows={rowsAgrupadas}
        total={100}
        pagina={1}
        filtro="pendientes"
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )
    fireEvent.click(screen.getByLabelText('Seleccionar Jean Clásico'))
    expect(screen.getByText('1 seleccionados')).toBeInTheDocument()

    rerender(
      <ControlDePreciosView
        rows={rowsAgrupadas}
        total={100}
        pagina={2}
        filtro="pendientes"
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )
    expect(screen.getByText('0 seleccionados')).toBeInTheDocument()
  })

  it('"Aplicar a todos" abre resumen en ConfirmDialog, confirma y recarga; con precios-cambiaron vuelve a pedir resumen', async () => {
    mockAplicarFiltrados
      .mockResolvedValueOnce({ ok: false, reason: 'precios-cambiaron' })
      .mockResolvedValueOnce({ ok: true, data: { aplicados: 3 } })

    render(
      <ControlDePreciosView
        rows={rowsAgrupadas}
        total={3}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={true}
        puedeAplicar={true}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /aplicar a todos/i }))
    await waitFor(() => {
      expect(screen.getByText('Pendientes en el filtro')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => {
      expect(mockResumenAplicar).toHaveBeenCalledTimes(2)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => {
      expect(mockSuccess).toHaveBeenCalledWith('3 productos actualizados', undefined)
    })
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('el mensaje final de "Aplicar a todos" suma suben+bajan+primer_precio y aclara sin_cambio_regla_o_costo', async () => {
    mockResumenAplicar.mockResolvedValueOnce({
      ok: true,
      data: {
        total_pendientes: 5,
        suben: 2,
        bajan: 1,
        primer_precio: 0,
        sin_cambio_regla_o_costo: 2,
        huella: 'huella-mixta',
      },
    })
    mockAplicarFiltrados.mockResolvedValueOnce({ ok: true, data: { aplicados: 5 } })

    render(
      <ControlDePreciosView
        rows={rowsAgrupadas}
        total={5}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={true}
        puedeAplicar={true}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /aplicar a todos/i }))
    await waitFor(() => {
      expect(screen.getByText('Pendientes en el filtro')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => {
      expect(mockSuccess).toHaveBeenCalledWith(
        '3 productos actualizados',
        '2 quedaron igual por no tener regla o costo.',
      )
    })
  })

  it('después de recalcular no conserva en la selección productos que ya no están en la página', () => {
    const { rerender } = render(
      <ControlDePreciosView
        rows={rowsAgrupadas}
        total={3}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )
    fireEvent.click(screen.getByLabelText('Seleccionar Jean Clásico'))
    fireEvent.click(screen.getByLabelText('Seleccionar Remera Lisa'))
    expect(screen.getByText('2 seleccionados')).toBeInTheDocument()

    // Jean Clásico salió de la página tras recalcular; Remera Lisa sigue
    rerender(
      <ControlDePreciosView
        rows={[rowsAgrupadas[1]]}
        total={1}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )
    expect(screen.getByText('1 seleccionados')).toBeInTheDocument()
  })

  it('sin ver_costos o sin ver_margenes una fila sin motivo muestra "—" y no "Al día"', () => {
    render(
      <ControlDePreciosView
        rows={[{ ...baseRow, costo_vigente: null, precio_proyectado: null, regla_margen_nombre: null, motivo: null, tipo: 'nada' }]}
        total={1}
        pagina={1}
        puedeVerCostos={false}
        puedeVerMargenes={true}
      />,
    )
    expect(screen.queryByText('Al día')).not.toBeInTheDocument()
  })

  it('si falla el resumen de "Aplicar a todos", deshabilita confirmar y ofrece Reintentar', async () => {
    mockResumenAplicar
      .mockResolvedValueOnce({ ok: false, reason: 'payload-invalido' })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          total_pendientes: 1,
          suben: 1,
          bajan: 0,
          primer_precio: 0,
          sin_cambio_regla_o_costo: 0,
          huella: 'h2',
        },
      })

    render(
      <ControlDePreciosView
        rows={rowsAgrupadas}
        total={3}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={true}
        puedeAplicar={true}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /aplicar a todos/i }))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => {
      expect(screen.getByText('Pendientes en el filtro')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Confirmar' })).not.toBeDisabled()
  })

  it('al recalcular en lote avisa cuántos quedaron igual por no tener regla o costo', async () => {
    const { recalcularBatchAction } = await import('@/app/(app)/precios/_actions/reglas')
    vi.mocked(recalcularBatchAction).mockResolvedValue({
      ok: true,
      data: { resultados: { 'p-con': 30000, 'p-sin': 20000 } },
    })

    const productos: ControlPreciosRow[] = [
      {
        ...baseRow,
        id_producto: 'p-con',
        nombre: 'Con Regla',
        motivo: 'cambio',
        tipo: 'pendiente',
      },
      {
        ...baseRow,
        id_producto: 'p-sin',
        nombre: 'Sin Regla',
        regla_margen_nombre: null,
        id_regla_margen_resuelta: null,
        precio_proyectado: null,
        diferencia_pct: null,
        estado: 'sin-regla',
        motivo: 'sin-regla',
        tipo: 'aviso',
      },
    ]

    render(
      <ControlDePreciosView
        rows={productos}
        total={2}
        pagina={1}
        puedeVerCostos={true}
        puedeVerMargenes={true}
      />,
    )
    fireEvent.click(screen.getByLabelText('Seleccionar Con Regla'))
    fireEvent.click(screen.getByLabelText('Seleccionar Sin Regla'))
    fireEvent.click(screen.getByRole('button', { name: /recalcular 2/i }))

    await waitFor(() => {
      expect(mockSuccess).toHaveBeenCalledWith('Actualizados 1 / 2', '1 quedó igual por no tener regla.')
    })
  })
})
