import { describe, expect, it } from 'vitest'
import { resolverAnchoTicket } from './ancho-ticket'

describe('resolverAnchoTicket', () => {
  it.each([[58, 58], [80, 80], [undefined, 80], [null, 80], ['58', 80], [70, 80]])(
    'con %j usa el rollo de %d mm',
    (valor, esperado) => expect(resolverAnchoTicket(valor)).toBe(esperado),
  )
})
