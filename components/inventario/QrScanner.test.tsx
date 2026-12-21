import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QrScanner } from './QrScanner'

const camara = vi.hoisted(() => ({
  leer: (_codigo: string) => {},
  fallo: null as { name: string } | null,
  stop: vi.fn(),
}))

vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatReader: class {
    decodeFromConstraints(_c: unknown, _v: unknown, cb: (r: { getText: () => string }) => void) {
      camara.leer = (codigo) => cb({ getText: () => codigo })
      return camara.fallo ? Promise.reject(camara.fallo) : Promise.resolve({ stop: camara.stop })
    }
  },
}))

const leer = (codigo: string) => act(async () => camara.leer(codigo))
const pasa = (ms: number) => vi.setSystemTime(Date.now() + ms)
const aviso = () => screen.getByRole('status')

describe('QrScanner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    camara.fallo = null
    vi.useFakeTimers({ toFake: ['Date'] })
  })
  afterEach(() => vi.useRealTimers())

  it('muestra sobre la imagen qué prenda entró y cuántas van', () => {
    const props = { onDetected: vi.fn(), onClose: vi.fn() }
    const { rerender } = render(<QrScanner {...props} agregados={['Aro']} />)
    // Lo que ya estaba al abrir la cámara no se anuncia como recién leído.
    expect(aviso()).toHaveTextContent('Apuntá al código')

    rerender(<QrScanner {...props} agregados={['Aro', 'Esclava']} />)
    expect(aviso()).toHaveTextContent('✓ Esclava2 en la lista')

    rerender(<QrScanner {...props} agregados={['Aro']} />)
    expect(aviso()).toHaveTextContent('Apuntá al código')
  })

  it('el motivo por el que no se cargó tapa al último agregado', () => {
    const props = { onDetected: vi.fn(), onClose: vi.fn() }
    const { rerender } = render(<QrScanner {...props} agregados={[]} />)
    rerender(<QrScanner {...props} agregados={['Aro']} aviso="Ese artículo ya está en la lista." />)
    expect(aviso()).toHaveTextContent('Ese artículo ya está en la lista.')
    expect(aviso()).not.toHaveTextContent('Aro')
  })

  it('un código quieto frente a la cámara se lee una sola vez', async () => {
    const onDetected = vi.fn()
    render(<QrScanner onDetected={onDetected} onClose={vi.fn()} />)
    await leer('A1')
    for (let i = 0; i < 5; i++) {
      pasa(1000)
      await leer('A1')
    }
    expect(onDetected).toHaveBeenCalledTimes(1)

    // Se alejó y volvió: es otra lectura.
    pasa(1600)
    await leer('A1')
    expect(onDetected).toHaveBeenCalledTimes(2)
  })

  it('mientras busca una prenda lo dice y no toma otra; al terminar sí', async () => {
    let terminar = () => {}
    const onDetected = vi.fn(() => new Promise<void>((r) => (terminar = r)))
    render(<QrScanner onDetected={onDetected} onClose={vi.fn()} />)

    await leer('A1')
    expect(aviso()).toHaveTextContent('Buscando…')
    await leer('B2')
    expect(onDetected).toHaveBeenCalledTimes(1)

    await act(async () => terminar())
    await leer('B2')
    expect(onDetected).toHaveBeenLastCalledWith('B2')
  })

  it('usa siempre el manejador del último render, no el de cuando se abrió', async () => {
    const viejo = vi.fn()
    const nuevo = vi.fn()
    const { rerender } = render(<QrScanner onDetected={viejo} onClose={vi.fn()} />)
    rerender(<QrScanner onDetected={nuevo} onClose={vi.fn()} />)
    await leer('A1')
    expect(viejo).not.toHaveBeenCalled()
    expect(nuevo).toHaveBeenCalledWith('A1')
  })

  it('sin permiso explica qué hacer y no invita a apuntar', async () => {
    camara.fallo = { name: 'NotAllowedError' }
    render(<QrScanner onDetected={vi.fn()} onClose={vi.fn()} />)
    expect(await screen.findByText(/Permiso de cámara denegado/)).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('Cerrar cámara avisa, y al desmontarse apaga la cámara', async () => {
    const onClose = vi.fn()
    const { unmount } = render(<QrScanner onDetected={vi.fn()} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar cámara' }))
    expect(onClose).toHaveBeenCalled()
    await act(async () => {})
    unmount()
    expect(camara.stop).toHaveBeenCalled()
  })
})
