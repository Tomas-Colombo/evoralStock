import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RvpItemStockResuelto } from '@/lib/types/revendedoras'
import { buscarItemStockRevendedoraAction, registrarVentaRevendedoraAction } from '../actions'
import { VenderModal } from './VenderModal'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))
vi.mock('../actions', () => ({
  buscarItemStockRevendedoraAction: vi.fn(),
  registrarVentaRevendedoraAction: vi.fn(),
}))

const camara = vi.hoisted(() => ({ leer: (_codigo: string) => {} }))
vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints(_c: unknown, _v: unknown, cb: (r: { getText: () => string }) => void) {
      camara.leer = (codigo) => cb({ getText: () => codigo })
      return Promise.resolve({ stop: () => {} })
    }
  },
}))

const item = (id: string, descripcion: string, precio: number | null = 1000): RvpItemStockResuelto => ({
  id_item: id, id_producto: `p-${id}`, descripcion, sku: id, talle: null, precio_venta: precio,
})

function stock(porCodigo: Record<string, RvpItemStockResuelto[]>) {
  vi.mocked(buscarItemStockRevendedoraAction).mockImplementation(async (raw) => {
    const { codigo, excluir = [] } = raw as { codigo: string; excluir?: string[] }
    return { ok: true, data: (porCodigo[codigo] ?? []).filter((i) => !excluir.includes(i.id_item)) }
  })
}

function abrirConCamara() {
  const onClose = vi.fn()
  render(<VenderModal open onClose={onClose} />)
  fireEvent.click(screen.getByRole('button', { name: /Usar cámara/ }))
  return { onClose }
}
const leer = (codigo: string) => act(async () => camara.leer(codigo))
const confirmar = () => screen.getByRole('button', { name: /Confirmar venta/ })

describe('VenderModal con la cámara', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    stock({ A1: [item('i-1', 'Esclava')], B2: [item('i-2', 'Aro', 500)] })
  })

  it('cada lectura se anuncia sobre la imagen y queda primera en la lista', async () => {
    abrirConCamara()
    expect(confirmar()).toBeDisabled()

    await leer('A1')
    expect(screen.getByRole('status')).toHaveTextContent('✓ Esclava1 en la lista')
    await leer('B2')
    expect(screen.getByRole('status')).toHaveTextContent('✓ Aro2 en la lista')

    const filas = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(filas.map((f) => within(f).getByRole('button').getAttribute('aria-label'))).toEqual([
      'Quitar Aro',
      'Quitar Esclava',
    ])
  })

  it('confirma sin tener que cerrar la cámara', async () => {
    vi.mocked(registrarVentaRevendedoraAction).mockResolvedValue({ ok: true } as never)
    const { onClose } = abrirConCamara()
    await leer('A1')
    await leer('B2')

    expect(screen.getByRole('button', { name: 'Cerrar cámara' })).toBeInTheDocument()
    expect(confirmar()).toBeEnabled()
    fireEvent.click(confirmar())

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(registrarVentaRevendedoraAction).toHaveBeenCalledWith(
      expect.objectContaining({ id_items: ['i-1', 'i-2'] }),
    )
  })

  it('volver a leer una etiqueta ya cargada no dice que la prenda no existe', async () => {
    abrirConCamara()
    await leer('A1')
    await leer('B2')
    await leer('A1')
    expect(screen.getByRole('status')).toHaveTextContent('Ese artículo ya está en la lista.')
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2)
  })

  it('un código ajeno y una prenda sin precio dicen por qué no entraron', async () => {
    stock({ C3: [item('i-3', 'Anillo', null)] })
    abrirConCamara()
    await leer('XX')
    expect(screen.getByRole('status')).toHaveTextContent('No encontramos ese artículo en tu stock.')
    await leer('C3')
    expect(screen.getByRole('status')).not.toHaveTextContent('Anillo')
    expect(confirmar()).toBeDisabled()
  })

  it('si el código es de varias prendas pide elegir cuál', async () => {
    stock({ D4: [item('i-4', 'Dije chico'), item('i-5', 'Dije grande')] })
    abrirConCamara()
    await leer('D4')
    expect(screen.getByRole('status')).toHaveTextContent('Elegí abajo cuál querés agregar.')
    fireEvent.click(screen.getByRole('button', { name: /Dije grande/ }))
    expect(screen.getByRole('status')).toHaveTextContent('✓ Dije grande')
  })
})
