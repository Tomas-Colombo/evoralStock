import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import type { GananciaPorProductoRow } from '@/lib/types/reportes'
import { GananciaProyectadaClient } from './GananciaProyectadaClient'

const pushMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
  usePathname: () => '/precios',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/components/inventario/QrScanner', () => ({
  QrScanner: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected('QR-123')}>
      Simular lectura
    </button>
  ),
}))

function renderizar(props: Partial<ComponentProps<typeof GananciaProyectadaClient>> = {}) {
  return render(
    <GananciaProyectadaClient
      rows={[]}
      catalogo={[{ id_producto: 'p-1', nombre: 'Remera Algodón', sku: 'REM-1' }]}
      categorias={[]}
      initialSearch=""
      initialCategoria=""
      initialPrecio=""
      page={1}
      pageSize={20}
      total={0}
      volverHref="/precios#ganancia"
      {...props}
    />,
  )
}

function fila(over: Partial<GananciaPorProductoRow> = {}): GananciaPorProductoRow {
  return {
    id_producto: 'p-1',
    nombre: 'Remera',
    sku: null,
    id_categoria: 'c-1',
    categoria_nombre: 'Remeras',
    costo_vigente: 100,
    moneda: 'ARS',
    precio_venta: 200,
    ganancia_unitaria: 100,
    margen_pct: 50,
    precio_venta_desactualizado: false,
    pendiente: false,
    id_regla_aplicada: 'r-1',
    numero_regla: 12,
    regla_de_baja: false,
    ...over,
  }
}

describe('GananciaProyectadaClient · columna Regla', () => {
  it('va a la izquierda de Margen y el número lleva a la regla con la vista de origen', () => {
    renderizar({ rows: [fila()], total: 1, volverHref: '/precios?gq=rem&gpage=2#ganancia' })
    const encabezados = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(encabezados.indexOf('Regla')).toBe(encabezados.indexOf('Margen') - 1)
    const url = new URL(screen.getByRole('link', { name: '12' }).getAttribute('href')!, 'http://localhost')
    expect(url.searchParams.get('regla')).toBe('r-1')
    expect(url.searchParams.get('from')).toBe('/precios?gq=rem&gpage=2#ganancia')
  })

  it('REQ-NR-03 N3: sin regla aplicada no hay link', () => {
    renderizar({ rows: [fila({ id_regla_aplicada: null, numero_regla: null })], total: 1 })
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('REQ-NR-03 N4: regla dada de baja muestra el número sin link', () => {
    renderizar({ rows: [fila({ regla_de_baja: true })], total: 1 })
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText('dada de baja')).toBeInTheDocument()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('GananciaProyectadaClient', () => {
  beforeEach(() => {
    pushMock.mockClear()
    window.history.replaceState(null, '', '/precios?gpage=3')
  })

  it('la cámara busca el código leído y vuelve a la primera página', () => {
    renderizar()
    fireEvent.click(screen.getByRole('button', { name: 'Escanear código con cámara' }))
    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))
    expect(pushMock).toHaveBeenCalledWith('/precios?gq=QR-123', { scroll: false })
  })

  it('sugiere productos y elegir uno filtra la tabla', () => {
    renderizar()
    fireEvent.change(screen.getByLabelText('Buscar producto'), { target: { value: 'algodon' } })
    fireEvent.mouseDown(screen.getByRole('option', { name: /Remera Algodón/ }))
    expect(pushMock.mock.calls[0][0]).toContain('gq=Remera+Algod')
  })

  it('filtra por estado del precio', () => {
    renderizar()
    const estado = screen.getByLabelText('Estado del precio')
    fireEvent.change(estado, { target: { value: 'desactualizado' } })
    expect(pushMock).toHaveBeenCalledWith('/precios?gprecio=desactualizado', { scroll: false })
  })

  it('limpiar saca todos los filtros', () => {
    window.history.replaceState(null, '', '/precios?gq=a&gcat=b&gprecio=sin_precio')
    renderizar({ initialPrecio: 'sin_precio' })
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }))
    expect(pushMock).toHaveBeenCalledWith('/precios', { scroll: false })
  })
})
