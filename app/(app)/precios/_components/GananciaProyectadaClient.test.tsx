import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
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
      {...props}
    />,
  )
}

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
