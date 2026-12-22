import { describe, expect, it } from 'vitest'
import { esBorradorTallePendiente } from './talles'

describe('esBorradorTallePendiente', () => {
  it('devuelve false si borrador es null', () => {
    expect(esBorradorTallePendiente(null, [], 5)).toBe(false)
  })

  it('devuelve false si la cantidad del borrador es 0, vacía o inválida', () => {
    expect(esBorradorTallePendiente({ talle: 'XS', cantidad: '' }, [], 5)).toBe(false)
    expect(esBorradorTallePendiente({ talle: 'XS', cantidad: '0' }, [], 5)).toBe(false)
    expect(esBorradorTallePendiente({ talle: 'XS', cantidad: 'abc' }, [], 5)).toBe(false)
  })

  it('devuelve false si no queda cupo respecto de max', () => {
    expect(
      esBorradorTallePendiente({ talle: 'M', cantidad: '1' }, [{ talle: 'S', cantidad: 3 }], 3),
    ).toBe(false)
    expect(esBorradorTallePendiente({ talle: 'M', cantidad: '1' }, [], 0)).toBe(false)
  })

  it('devuelve true si hay borrador con cantidad > 0 y queda cupo (o no hay tope)', () => {
    expect(
      esBorradorTallePendiente({ talle: 'XS', cantidad: '1' }, [{ talle: 'S', cantidad: 2 }], 3),
    ).toBe(true)
    expect(esBorradorTallePendiente({ talle: null, cantidad: '2' }, [])).toBe(true)
  })
})
