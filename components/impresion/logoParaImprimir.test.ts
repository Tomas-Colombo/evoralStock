import { afterEach, describe, expect, it, vi } from 'vitest'
import { aTintaSobrePapel, logoParaImprimir } from './logoParaImprimir'

type Px = [number, number, number, number]
const VACIO: Px = [0, 0, 0, 0]
const imagen = (...px: Px[]) => new Uint8ClampedArray(px.flat())
/** Gris de cada píxel ya impreso; de paso exige que quede opaco. */
function grises(px: Uint8ClampedArray) {
  const salida: number[] = []
  for (let i = 0; i < px.length; i += 4) {
    expect(px[i + 3]).toBe(255)
    salida.push(px[i])
  }
  return salida
}

describe('aTintaSobrePapel', () => {
  it('un logo blanco con fondo transparente sale oscuro sobre papel blanco', () => {
    const px = imagen([255, 255, 255, 255], VACIO, VACIO)
    expect(aTintaSobrePapel(px)).toBe(true)
    const [logo, fondo] = grises(px)
    expect(logo).toBeLessThan(80)
    expect(fondo).toBe(255)
  })

  it('un logo oscuro con fondo transparente se queda oscuro', () => {
    const px = imagen([20, 20, 20, 255], VACIO)
    aTintaSobrePapel(px)
    const [logo, fondo] = grises(px)
    expect(logo).toBeLessThan(80)
    expect(fondo).toBe(255)
  })

  it('un fondo propio oscuro se invierte para no imprimir un bloque negro', () => {
    const negro: Px = [0, 0, 0, 255]
    const px = imagen(negro, negro, negro, negro, [255, 255, 255, 255])
    aTintaSobrePapel(px)
    const g = grises(px)
    expect(g[0]).toBe(255)
    expect(g[4]).toBeLessThan(80)
  })

  it('una imagen totalmente transparente avisa que no hay nada para imprimir', () => {
    expect(aTintaSobrePapel(imagen(VACIO, VACIO))).toBe(false)
  })
})

describe('logoParaImprimir', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('un logo caído devuelve null en vez de frenar el ticket', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')))
    await expect(logoParaImprimir('https://x.test/logo.png')).resolves.toBeNull()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    await expect(logoParaImprimir('https://x.test/logo.png')).resolves.toBeNull()
  })
})
