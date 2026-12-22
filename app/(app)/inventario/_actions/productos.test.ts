import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthorizationError } from '@/lib/dal/errors'
import { resolverProductoDeCodigoAction } from './productos'

const fakeSession = {
  tenantId: 'tenant-1',
  user: { id: 'user-1', email: 'test@example.com' },
  role: 'admin',
  modules: {},
}

vi.mock('@/lib/dal/session', () => ({
  verifySession: vi.fn(),
}))

vi.mock('@/lib/dal/guard', () => ({
  requireModuleRole: vi.fn(),
  hasModuleAccess: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/codigo', () => ({
  resolverCodigo: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/producto', () => ({
  updateProducto: vi.fn(),
}))

vi.mock('@/lib/dal/precios/cotizacion', () => ({
  leerCotizacionVigente: vi.fn(),
}))

vi.mock('@/lib/dal/inventario/item', () => ({
  spAsignarTallesAProducto: vi.fn(),
}))

vi.mock('@/lib/inventario/aplicacion/crear-producto', () => ({
  crearProducto: vi.fn(),
}))

import * as session from '@/lib/dal/session'
import * as guard from '@/lib/dal/guard'
import * as dalCodigo from '@/lib/dal/inventario/codigo'

describe('resolverProductoDeCodigoAction (inventario)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(session.verifySession).mockResolvedValue(fakeSession as never)
  })

  it('gate 1: rechaza si no tiene permiso inventario.crear y no llega al DAL', async () => {
    vi.mocked(guard.requireModuleRole).mockRejectedValueOnce(
      new AuthorizationError('no-permission'),
    )

    const res = await resolverProductoDeCodigoAction({ codigo: 'REM-001' })
    expect(res).toEqual({ ok: false, reason: 'no-permission' })
    expect(guard.requireModuleRole).toHaveBeenCalledWith(fakeSession, 'inventario', 'crear')
    expect(dalCodigo.resolverCodigo).not.toHaveBeenCalled()
  })

  it('gate 2: rechaza payload inválido o con claves de más sin llegar al DAL', async () => {
    vi.mocked(guard.requireModuleRole).mockResolvedValue(undefined)

    expect(await resolverProductoDeCodigoAction({ codigo: '   ' })).toEqual({
      ok: false,
      reason: 'payload-invalido',
    })
    expect(await resolverProductoDeCodigoAction({ codigo: 'x'.repeat(101) })).toEqual({
      ok: false,
      reason: 'payload-invalido',
    })
    expect(await resolverProductoDeCodigoAction({ codigo: 'REM-001', extra: true })).toEqual({
      ok: false,
      reason: 'payload-invalido',
    })
    expect(dalCodigo.resolverCodigo).not.toHaveBeenCalled()
  })

  it('gate 3: éxito devuelve únicamente idProducto', async () => {
    vi.mocked(guard.requireModuleRole).mockResolvedValueOnce(undefined)
    vi.mocked(dalCodigo.resolverCodigo).mockResolvedValueOnce({
      tipo: 'item',
      item: {
        id_item: 'item-1',
        id_producto: 'prod-1',
        qr_code: 'QR-1',
      } as never,
    })

    const res = await resolverProductoDeCodigoAction({ codigo: '  QR-1  ' })
    expect(dalCodigo.resolverCodigo).toHaveBeenCalledWith('QR-1', { nombre: false })
    expect(res).toEqual({ ok: true, data: { idProducto: 'prod-1' } })
  })

  it('gate 3: devuelve item-not-found si el código no existe', async () => {
    vi.mocked(guard.requireModuleRole).mockResolvedValueOnce(undefined)
    vi.mocked(dalCodigo.resolverCodigo).mockResolvedValueOnce(null)

    const res = await resolverProductoDeCodigoAction({ codigo: 'NO-EXISTE' })
    expect(res).toEqual({ ok: false, reason: 'item-not-found' })
  })
})
