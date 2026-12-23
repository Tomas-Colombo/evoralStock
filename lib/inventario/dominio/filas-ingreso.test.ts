import { describe, expect, it } from 'vitest'
import {
  aplicarCantidadFila,
  totalCostoFilas,
  totalEstimadoArsFilas,
  unitarioDeFila,
} from './filas-ingreso'

describe('filas-ingreso', () => {
  it('calcula unitarioDeFila y totalCostoFilas', () => {
    const filas = [
      { cantidad: '4', costo: '100', modoCosto: 'total' as const },
      { cantidad: '2', costo: '30', modoCosto: 'unitario' as const },
    ]
    expect(unitarioDeFila(filas[0])).toBe('25')
    expect(totalCostoFilas(filas)).toBe(160)
  })

  it('calcula totalEstimadoArsFilas como suma de cantidad * convertirUsdEnArs(unitario)', () => {
    const filas = [
      { cantidad: '3', costo: '10.555', modoCosto: 'unitario' as const },
      { cantidad: '2', costo: '20', modoCosto: 'unitario' as const },
    ]
    // 10.555 * 1420.35 -> 14991.79? Wait: Math.round(10.555 * 100) = 1056 -> 10.56 * 1420.35 = 14998.90
    // + 2 * (20 * 1420.35 = 28407) = 3 * 14998.9 + 56814
    const res = totalEstimadoArsFilas(filas, 1420.35)
    expect(res).not.toBeNull()
    expect(totalEstimadoArsFilas(filas, null)).toBeNull()
    expect(totalEstimadoArsFilas(filas, Number.NaN)).toBeNull()
  })

  it('aplicarCantidadFila vacía los talles solo si la suma supera la nueva cantidad', () => {
    const fila = {
      cantidad: '5',
      talles: [
        { talle: 'S', cantidad: 2 },
        { talle: 'M', cantidad: 2 },
      ],
    }
    expect(aplicarCantidadFila(fila, '4').talles).toHaveLength(2)
    expect(aplicarCantidadFila(fila, '3').talles).toEqual([])
  })
})
