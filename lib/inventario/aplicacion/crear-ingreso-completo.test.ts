import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/dal/inventario/ingreso', () => ({
  spCrearIngresoCompleto: vi.fn(),
}))

vi.mock('./conversion-carga', () => ({
  resolverConversionCarga: vi.fn(async (_moneda, lineas) => ({
    ok: true,
    cotizacionValor: null,
    cotizacionFechaValor: null,
    cotizacionDesactualizada: false,
    lineas,
  })),
}))

import { spCrearIngresoCompleto } from '@/lib/dal/inventario/ingreso'
import { crearIngresoCompleto } from './crear-ingreso-completo'

const BASE_INPUT = {
  idProveedor: 'prov-cliente',
  tipoIngreso: 'compra' as const,
  numeroRemito: 'REM-CLIENTE',
  lineas: [
    {
      esNuevo: true,
      idProducto: null,
      idCategoria: 'cat-1',
      nombre: 'Remera',
      cantidad: 3,
      costoUnitario: 1000,
    },
  ],
}

// REQ-ALTA-01: la lectura del origen, el chequeo de remito duplicado y el
// rollback ahora ocurren dentro de sp_crear_ingreso_completo; el caso de uso
// normaliza, convierte y delega en una sola llamada.
describe('crearIngresoCompleto — delegación atómica en spCrearIngresoCompleto', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(spCrearIngresoCompleto).mockResolvedValue({
      idIngreso: 'ing-nuevo',
      itemsGenerados: 3,
    })
  })

  it('pasa agregarAIngreso al SP y devuelve id e itemsGenerados', async () => {
    const res = await crearIngresoCompleto({
      ...BASE_INPUT,
      agregarAIngreso: 'ing-origen',
    })

    expect(res).toEqual({
      ok: true,
      data: { id: 'ing-nuevo', itemsGenerados: 3, cotizacionDesactualizada: false },
    })
    expect(spCrearIngresoCompleto).toHaveBeenCalledWith(
      expect.objectContaining({
        agregarAIngreso: 'ing-origen',
        idProveedor: 'prov-cliente',
        tipoIngreso: 'compra',
        numeroRemito: 'REM-CLIENTE',
      }),
    )
  })

  it('propaga los slugs limpios del origen, parte-remito-conflicto y remito-duplicado desde el DAL', async () => {
    for (const reason of [
      'ingreso-not-found',
      'ingreso-no-confirmado',
      'ingreso-ya-cancelado',
      'ingreso-sin-remito',
      'parte-remito-conflicto',
      'remito-duplicado: REM-CLIENTE',
      'proveedor-requerido',
    ]) {
      vi.mocked(spCrearIngresoCompleto).mockRejectedValueOnce(new Error(reason))
      await expect(
        crearIngresoCompleto({ ...BASE_INPUT, agregarAIngreso: 'ing-1' }),
      ).resolves.toEqual({ ok: false, reason })
    }
  })

  it('permite compra sin proveedor', async () => {
    vi.mocked(spCrearIngresoCompleto).mockResolvedValueOnce({
      idIngreso: 'ing-compra',
      itemsGenerados: 3,
    })

    const res = await crearIngresoCompleto({
      ...BASE_INPUT,
      idProveedor: null,
      tipoIngreso: 'compra',
    })
    expect(res).toEqual({
      ok: true,
      data: { id: 'ing-compra', itemsGenerados: 3, cotizacionDesactualizada: false },
    })
  })
})
