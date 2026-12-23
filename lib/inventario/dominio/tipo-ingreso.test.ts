import { describe, expect, it } from 'vitest'
import { TIPOS_PROVEEDOR } from '@/lib/types/inventario'
import { tipoIngresoDeProveedor } from './tipo-ingreso'

describe('tipoIngresoDeProveedor', () => {
  it('devuelve consignacion solo cuando el proveedor es consignatario y la consignación está habilitada', () => {
    expect(tipoIngresoDeProveedor('consignatario', true)).toBe('consignacion')
  })

  it('devuelve compra cuando el proveedor es consignatario pero la consignación está apagada', () => {
    expect(tipoIngresoDeProveedor('consignatario', false)).toBe('compra')
  })

  it.each(TIPOS_PROVEEDOR.filter((t) => t !== 'consignatario'))(
    'devuelve compra para proveedor %s aunque la consignación esté habilitada',
    (tipo) => {
      expect(tipoIngresoDeProveedor(tipo, true)).toBe('compra')
      expect(tipoIngresoDeProveedor(tipo, false)).toBe('compra')
    },
  )
})
