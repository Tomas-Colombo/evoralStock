import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ProductosTableClient } from './ProductosTableClient'
import type { ProductoSinCosto } from '@/lib/types/inventario'

const pushMock = vi.fn()
const replaceMock = vi.fn()
let searchParamsActual = new URLSearchParams()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
  }),
  usePathname: () => '/inventario',
  useSearchParams: () => searchParamsActual,
}))

vi.mock('@/components/inventario/QrScanner', () => ({
  QrScanner: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected('QR/ABC 123')}>
      Simular lectura
    </button>
  ),
}))

function productoRow(override: Partial<ProductoSinCosto> = {}): ProductoSinCosto {
  return {
    id_producto: 'p-1',
    id_tenant: 't-1',
    id_categoria: 'c-1',
    sku: 'REM-01',
    nombre: 'Remera Básica',
    descripcion: null,
    stock_minimo: 0,
    peso_gramos: null,
    activo: true,
    es_nuevo: false,
    precio_venta: 1000,
    precio_venta_resuelto_at: null,
    precio_venta_desactualizado: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    categoria: null,
    stock_disponible: 5,
    stock_total: 5,
    ...override,
  }
}

describe('ProductosTableClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    searchParamsActual = new URLSearchParams()
    window.history.replaceState(null, '', '/inventario')
  })

  it('escanear con la cámara navega a /inventario/buscar/<código codificado>', () => {
    render(
      <ProductosTableClient
        rows={[]}
        catalogo={[]}
        categorias={[]}
        initialSearch=""
        initialCategoria=""
        page={1}
        pageSize={20}
        total={0}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))

    expect(pushMock).toHaveBeenCalledWith('/inventario/buscar/QR%2FABC%20123')
  })

  it('filtra por antigüedad de stock y muestra cuántas unidades son', () => {
    const props = {
      catalogo: [],
      categorias: [],
      initialSearch: '',
      initialCategoria: '',
      page: 1,
      pageSize: 20,
      total: 1,
    }
    const { rerender } = render(<ProductosTableClient {...props} rows={[productoRow()]} />)
    fireEvent.change(screen.getByLabelText('Stock y precio'), { target: { value: '90' } })
    expect(replaceMock.mock.calls.concat(pushMock.mock.calls)[0][0]).toContain('stock=90')

    rerender(
      <ProductosTableClient
        {...props}
        initialStock="90"
        rows={[productoRow({ dias_en_stock: 120, stock_antiguo: 2 })]}
      />,
    )
    expect(screen.getByText(/2 de 5 · hasta 120 días/)).toBeInTheDocument()
  })

  it('conserva el estado elegido al buscar y Limpiar filtros vuelve a Activos', () => {
    searchParamsActual = new URLSearchParams('estado=baja')
    window.history.replaceState(null, '', '/inventario?estado=baja')
    render(
      <ProductosTableClient
        rows={[]}
        catalogo={[]}
        categorias={[]}
        initialSearch=""
        initialCategoria=""
        initialEstado="baja"
        page={1}
        pageSize={20}
        total={0}
      />,
    )

    expect(screen.getByLabelText('Estado')).toHaveValue('baja')

    const buscador = screen.getByRole('combobox', { name: 'Buscar producto' })
    fireEvent.change(buscador, { target: { value: 'Remera' } })
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

    expect(pushMock).toHaveBeenLastCalledWith('/inventario?estado=baja&q=Remera')

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(screen.getByLabelText('Estado')).toHaveValue('activos')
    expect(pushMock).toHaveBeenLastCalledWith('/inventario')
  })

  it('un producto de baja muestra badge "De baja" y no muestra Restock', () => {
    render(
      <ProductosTableClient
        rows={[
          productoRow({ id_producto: 'p-act', nombre: 'Activo', activo: true }),
          productoRow({ id_producto: 'p-baja', nombre: 'Inactivo', activo: false }),
        ]}
        catalogo={[]}
        categorias={[]}
        initialSearch=""
        initialCategoria=""
        initialEstado="todos"
        page={1}
        pageSize={20}
        total={2}
        puedeCrearIngreso={true}
      />,
    )

    expect(screen.getByText('De baja', { selector: 'span' })).toBeInTheDocument()
    const restockLinks = screen.getAllByRole('link', { name: 'Restock' })
    expect(restockLinks).toHaveLength(1)
    expect(restockLinks[0]).toHaveAttribute('href', '/inventario/ingresos/nuevo?producto=p-act')
  })

  it('sincroniza el selector de estado cuando cambia initialEstado al navegar', () => {
    const { rerender } = render(
      <ProductosTableClient
        rows={[]}
        catalogo={[]}
        categorias={[]}
        initialSearch=""
        initialCategoria=""
        initialEstado="baja"
        page={1}
        pageSize={20}
        total={0}
      />,
    )

    expect(screen.getByLabelText('Estado')).toHaveValue('baja')

    rerender(
      <ProductosTableClient
        rows={[]}
        catalogo={[]}
        categorias={[]}
        initialSearch=""
        initialCategoria=""
        initialEstado="activos"
        page={1}
        pageSize={20}
        total={0}
      />,
    )

    expect(screen.getByLabelText('Estado')).toHaveValue('activos')
  })

  it('con un SKU exacto, ese producto aparece primero en las sugerencias', () => {
    render(
      <ProductosTableClient
        rows={[]}
        catalogo={[
          { id_producto: 'p-1', nombre: 'Buzo REM-01 edición', sku: 'OTRO-99' },
          { id_producto: 'p-2', nombre: 'Campera', sku: 'REM-010' },
          { id_producto: 'p-3', nombre: 'Remera Básica', sku: 'REM-01' },
        ]}
        categorias={[]}
        initialSearch=""
        initialCategoria=""
        page={1}
        pageSize={20}
        total={0}
      />,
    )

    const buscador = screen.getByRole('combobox', { name: 'Buscar producto' })
    fireEvent.focus(buscador)
    fireEvent.change(buscador, { target: { value: 'REM-01' } })

    const opciones = screen.getAllByRole('option')
    expect(opciones[0]).toHaveTextContent('Remera Básica')
    expect(opciones[0]).toHaveTextContent('REM-01')
  })
})
