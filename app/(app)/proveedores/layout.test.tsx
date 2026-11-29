import { describe, expect, it, vi, beforeEach } from 'vitest'
import type { Session } from '@/lib/dal/session'

const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`)
})

vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}))

const sessionBase: Session = {
  user: { id: 'u-1', email: 'test@example.com' },
  tenantId: 't-1',
  rolId: 'r-1',
  rolNombre: 'Operador',
  permisos: { inventario: ['ver'] },
  modulosHabilitados: ['inventario'],
  subdominioOk: true,
  idRevendedora: null,
  marca: { nombre: 'Tienda', logoUrl: null },
}

let currentSession: Session = sessionBase

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(async () => currentSession),
}))

import ProveedoresLayout from './layout'

describe('ProveedoresLayout', () => {
  beforeEach(() => {
    redirectMock.mockClear()
  })

  it('redirige a /no-autorizado sin inventario.ver_proveedores', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver'] } }
    await expect(ProveedoresLayout({ children: <div>ok</div> })).rejects.toThrow(
      'REDIRECT:/no-autorizado?e=no-permission',
    )
  })

  it('permite acceso con inventario.ver_proveedores', async () => {
    currentSession = { ...sessionBase, permisos: { inventario: ['ver', 'ver_proveedores'] } }
    const res = await ProveedoresLayout({ children: <div>ok</div> })
    expect(res).toBeTruthy()
    expect(redirectMock).not.toHaveBeenCalled()
  })
})
