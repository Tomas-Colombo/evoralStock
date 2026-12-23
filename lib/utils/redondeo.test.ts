import { describe, expect, it } from 'vitest'
import { porcentajeDe, redondearCentavos } from './redondeo'

function exactoBigInt(montoStr: string, pctStr: string): number {
  const parse = (s: string, decs: number): bigint => {
    const neg = s.startsWith('-')
    const clean = neg ? s.slice(1) : s
    const [ent, frac = ''] = clean.split('.')
    const padded = (frac + '0'.repeat(decs)).slice(0, decs)
    const val = BigInt(ent + padded)
    return neg ? -val : val
  }
  const m = parse(montoStr, 4)
  const p = parse(pctStr, 4)
  const num = m * p
  const div = BigInt(100_000_000)
  const neg = num < BigInt(0)
  const abs = neg ? -num : num
  const q = abs / div
  const r = abs % div
  const res = r * BigInt(2) >= div ? q + BigInt(1) : q
  const signed = neg ? -res : res
  return signed === BigInt(0) ? 0 : Number(signed) / 100
}

describe('redondearCentavos', () => {
  it('redondea mitad hacia afuera de cero', () => {
    expect(redondearCentavos(1.005)).toBe(1.01)
    expect(redondearCentavos(1.00499)).toBe(1)
    expect(redondearCentavos(-1.005)).toBe(-1.01)
    expect(redondearCentavos(4152.855)).toBe(4152.86)
    expect(redondearCentavos(17133.795)).toBe(17133.8)
    expect(redondearCentavos(0)).toBe(0)
    expect(redondearCentavos(-0.001)).toBe(0)
    expect(redondearCentavos(0.004)).toBe(0)
  })

  it('devuelve 0 para valores no finitos', () => {
    expect(redondearCentavos(Number.NaN)).toBe(0)
    expect(redondearCentavos(Number.POSITIVE_INFINITY)).toBe(0)
    expect(redondearCentavos(Number.NEGATIVE_INFINITY)).toBe(0)
  })
})

describe('porcentajeDe', () => {
  it('cumple los casos obligatorios al 10,5%', () => {
    expect(porcentajeDe(39551, 10.5)).toBe(4152.86)
    expect(porcentajeDe(79431, 10.5)).toBe(8340.26)
    expect(porcentajeDe(163179, 10.5)).toBe(17133.8)
  })

  it('coincide con cálculo exacto BigInt en muchos montos y porcentajes', () => {
    const montos = [
      '0',
      '0.01',
      '1',
      '99.99',
      '100',
      '1234.56',
      '10500',
      '39551',
      '79431',
      '163179',
      '999999.99',
      '12345678.90',
    ]
    const pcts = ['0', '0.005', '0.5', '1.25', '2.5', '3.125', '10.5', '15', '21', '33.333', '100']

    for (const m of montos) {
      for (const p of pcts) {
        expect(porcentajeDe(Number(m), Number(p))).toBe(exactoBigInt(m, p))
      }
    }
  })

  it('devuelve 0 para valores no finitos', () => {
    expect(porcentajeDe(Number.NaN, 10)).toBe(0)
    expect(porcentajeDe(1000, Number.POSITIVE_INFINITY)).toBe(0)
  })
})
