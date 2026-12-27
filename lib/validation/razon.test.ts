import { describe, expect, it } from 'vitest'
import { ZodError } from 'zod'
import { extraerReasonZod } from './razon'

describe('extraerReasonZod', () => {
  it('devuelve el message del primer issue', () => {
    const error = new ZodError([
      { code: 'custom', path: ['nombre'], message: 'nombre-requerido' },
      { code: 'custom', path: ['otro'], message: 'otro-error' },
    ])
    expect(extraerReasonZod(error)).toBe('nombre-requerido')
  })

  it('devuelve payload-invalido cuando el mensaje está vacío', () => {
    const error = new ZodError([{ code: 'custom', path: ['nombre'], message: '' }])
    expect(extraerReasonZod(error)).toBe('payload-invalido')
  })

  it('devuelve payload-invalido cuando no hay issues', () => {
    const error = new ZodError([])
    expect(extraerReasonZod(error)).toBe('payload-invalido')
  })
})
