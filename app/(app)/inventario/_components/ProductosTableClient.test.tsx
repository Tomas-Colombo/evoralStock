import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ProductosTableClient } from './ProductosTableClient'

const pushMock = vi.fn()
const replaceMock = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
  }),
  usePathname: () => '/inventario',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@/components/inventario/QrScanner', () => ({
  QrScanner: ({ onDetected }: { onDetected: (code: string) => void }) => (
    <button type="button" onClick={() => onDetected('QR/ABC 123')}>
      Simular lectura
    </button>
  ),
}))

describe('ProductosTableClient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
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
})
