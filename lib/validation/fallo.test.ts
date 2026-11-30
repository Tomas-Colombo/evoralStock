import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { falloDeValidacion } from './fallo'

describe('falloDeValidacion', () => {
  it('incluye campo cuando path[0] es string', () => {
    const schema = z.strictObject({
      password: z.string().min(8, 'password-corto'),
    })
    const parsed = schema.safeParse({ password: '123' })
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(falloDeValidacion(parsed.error)).toEqual({
        ok: false,
        reason: 'password-corto',
        campo: 'password',
      })
    }
  })

  it('omite campo cuando el error es de raíz (sin path)', () => {
    const schema = z.strictObject({ a: z.string() })
    const parsed = schema.safeParse('no-es-objeto')
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      const res = falloDeValidacion(parsed.error)
      expect(res.ok).toBe(false)
      expect(res.campo).toBeUndefined()
    }
  })
})
