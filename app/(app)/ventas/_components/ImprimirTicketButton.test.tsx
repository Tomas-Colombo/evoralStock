import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logoParaImprimir } from '@/components/impresion/logoParaImprimir'
import type { VentaConDetalle } from '@/lib/types/ventas'
import { ImprimirTicketButton, type TiendaTicket } from './ImprimirTicketButton'

vi.mock('@/components/impresion/logoParaImprimir', () => ({ logoParaImprimir: vi.fn() }))

const VENTA = {
  fecha: '2026-12-21T15:00:00Z',
  total: 292301,
  cliente: null,
  comprobantes: [],
  pagos: [],
  lineas: [{ id_producto: 'p', precio_venta: 292301, producto: { nombre: 'Esclava' }, item: { talle: null } }],
} as unknown as VentaConDetalle

const TIENDA: TiendaTicket = { nombre: 'Glam Joyas', logoUrl: null, anchoTicketMm: 58 }
const hoja = () => document.querySelector<HTMLElement>('[data-hoja-ticket]')

async function imprimir(tienda = TIENDA) {
  render(<ImprimirTicketButton venta={VENTA} cuotas={[]} tienda={tienda} />)
  fireEvent.click(screen.getByRole('button', { name: 'Imprimir ticket' }))
  await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1))
}

describe('ImprimirTicketButton', () => {
  const decodeOriginal = HTMLImageElement.prototype.decode
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('print', vi.fn())
    // jsdom no implementa la decodificación de imágenes.
    HTMLImageElement.prototype.decode = () => Promise.resolve()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    HTMLImageElement.prototype.decode = decodeOriginal
  })

  it('imprime la hoja al ancho del rollo configurado', async () => {
    await imprimir()
    expect(hoja()!.firstElementChild).toHaveStyle({ width: '58mm' })
    const css = [...document.querySelectorAll('style')].map((s) => s.innerHTML).join()
    expect(css).toMatch(/@page \{ size: 58mm \d+mm; margin: 0; \}/)
    expect(hoja()).toHaveTextContent('Glam Joyas')
    expect(hoja()).toHaveTextContent('$ 292.301')
    expect(hoja()).toHaveTextContent('Documento no válido como factura')
  })

  it('usa el logo de la tienda, y si no se pudo cargar imprime el nombre', async () => {
    vi.mocked(logoParaImprimir).mockResolvedValue('data:image/png;base64,AA')
    await imprimir({ ...TIENDA, logoUrl: 'https://x.test/logo.png' })
    expect(logoParaImprimir).toHaveBeenCalledWith('https://x.test/logo.png')
    expect(hoja()!.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AA')
  })

  it('un logo caído no frena la impresión', async () => {
    vi.mocked(logoParaImprimir).mockResolvedValue(null)
    await imprimir({ ...TIENDA, logoUrl: 'https://x.test/logo.png' })
    expect(hoja()!.querySelector('img')).toBeNull()
    expect(hoja()).toHaveTextContent('Glam Joyas')
  })

  it('al terminar saca la hoja, para no ocultar la app en otra impresión', async () => {
    document.title = 'Venta'
    await imprimir()
    expect(document.title).toBe('Ticket 21-12-2026')
    act(() => void window.dispatchEvent(new Event('afterprint')))
    expect(hoja()).toBeNull()
    expect(document.title).toBe('Venta')
    expect(screen.getByRole('button', { name: 'Imprimir ticket' })).toBeEnabled()
  })
})
