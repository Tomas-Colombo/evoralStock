import { describe, expect, it } from 'vitest'
import type { Session } from '@/lib/dal/session'
import { itemsPermitidos } from './rutas'

function makeSession(inventarioPermisos: string[]): Session {
  return {
    user: { id: 'u-1', email: 'test@example.com' },
    tenantId: 't-1',
    rolId: 'r-1',
    rolNombre: 'Empleado',
    permisos: {
      inventario: inventarioPermisos,
    },
    modulosHabilitados: ['inventario', 'ventas', 'precios'],
    subdominioOk: true,
    idRevendedora: null,
    marca: { nombre: 'Tienda Test', logoUrl: null },
  }
}

describe('itemsPermitidos (sidebar)', () => {
  it('con solo inventario.ver muestra Inventario pero oculta Ingresos y Proveedores', () => {
    const hrefs = itemsPermitidos(makeSession(['ver'])).map((i) => i.href)
    expect(hrefs).toContain('/inventario')
    expect(hrefs).not.toContain('/inventario/ingresos')
    expect(hrefs).not.toContain('/proveedores')
  })

  it('con inventario.ver_ingresos muestra Ingresos', () => {
    const hrefs = itemsPermitidos(makeSession(['ver', 'ver_ingresos'])).map((i) => i.href)
    expect(hrefs).toContain('/inventario/ingresos')
    expect(hrefs).not.toContain('/proveedores')
  })

  it('con inventario.ver_proveedores muestra Proveedores', () => {
    const hrefs = itemsPermitidos(makeSession(['ver', 'ver_proveedores'])).map((i) => i.href)
    expect(hrefs).toContain('/proveedores')
    expect(hrefs).not.toContain('/inventario/ingresos')
  })
})
