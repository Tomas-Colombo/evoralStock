import { describe, expect, it } from 'vitest'
import { idDeUrl } from './descuentos'

describe('idDeUrl', () => {
  it('acepta un uuid', () => {
    const id = '146e4ddd-796b-40f7-9b5a-224bf4bb7df9'
    expect(idDeUrl(id)).toBe(id)
  })

  it('ignora un valor vacío o mal formado', () => {
    expect(idDeUrl(undefined)).toBeUndefined()
    expect(idDeUrl('')).toBeUndefined()
    expect(idDeUrl('abc')).toBeUndefined()
    expect(idDeUrl('146e4ddd-796b-40f7-9b5a-224bf4bb7df9,x')).toBeUndefined()
  })
})
