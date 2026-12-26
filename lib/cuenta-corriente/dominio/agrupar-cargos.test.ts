import { describe, expect, it } from 'vitest'
import type {
  CargoImputadoProveedor,
  IngresoSinValorizarProveedor,
} from '@/lib/types/cuenta-corriente'
import { agruparCargos } from './agrupar-cargos'

function crearCargo(
  overrides: Partial<CargoImputadoProveedor> = {},
): CargoImputadoProveedor {
  return {
    id_cargo: 'c-1',
    id_proveedor: 'p-1',
    origen: 'ingreso',
    id_ingreso: 'i-1',
    numero_remito: 'R-1',
    numero_parte: 1,
    fecha: '2026-03-10',
    fecha_vencimiento: null,
    moneda: 'ARS',
    total: 1000,
    dirigido: 0,
    a_cuenta: 0,
    pagado: 0,
    resta: 1000,
    vencido: false,
    ...overrides,
  }
}

describe('agruparCargos', () => {
  it('agrupa partes de la misma factura y ordena pendientes (viejo→nuevo) antes que pagadas (nuevo→viejo)', () => {
    const cargos: CargoImputadoProveedor[] = [
      crearCargo({ id_cargo: 'p1', numero_remito: 'R-PAG-1', fecha: '2026-01-05', pagado: 1000, resta: 0 }),
      crearCargo({ id_cargo: 'p2', numero_remito: 'R-PAG-2', fecha: '2026-02-05', pagado: 1000, resta: 0 }),
      crearCargo({ id_cargo: 'a2', numero_remito: 'R-PEN-2', fecha: '2026-03-20', resta: 500 }),
      crearCargo({ id_cargo: 'a1-1', numero_remito: 'R-PEN-1', numero_parte: 1, fecha: '2026-03-01', total: 400, resta: 400 }),
      crearCargo({ id_cargo: 'a1-2', numero_remito: 'R-PEN-1', numero_parte: 2, fecha: '2026-03-02', total: 600, resta: 600 }),
    ]
    const sinVal: IngresoSinValorizarProveedor[] = [
      { id_ingreso: 'sv-1', numero_remito: 'R-SV', numero_parte: null, fecha: '2026-03-10', fecha_vencimiento: null, moneda: 'ARS' },
    ]

    const grupos = agruparCargos(cargos, sinVal)
    expect(grupos.map((g) => g.clave)).toEqual([
      'remito::R-PEN-1::ARS',
      'sv::sv-1',
      'remito::R-PEN-2::ARS',
      'remito::R-PAG-2::ARS',
      'remito::R-PAG-1::ARS',
    ])

    const multi = grupos[0]
    expect(multi.tipo).toBe('factura')
    if (multi.tipo === 'factura') {
      expect(multi.partes).toHaveLength(2)
      expect(multi.total).toBe(1000)
      expect(multi.resta).toBe(1000)
    }
  })

  it('200 facturas paginadas de a 25 no parten ninguna factura entre dos páginas', () => {
    const cargos: CargoImputadoProveedor[] = []
    for (let i = 1; i <= 200; i++) {
      const rem = `REM-${String(i).padStart(3, '0')}`
      const fecha = `2026-${String(Math.floor((i - 1) / 28) + 1).padStart(2, '0')}-${String(((i - 1) % 28) + 1).padStart(2, '0')}`
      cargos.push(
        crearCargo({ id_cargo: `${i}-1`, numero_remito: rem, numero_parte: 1, fecha, total: 100, resta: 100 }),
        crearCargo({ id_cargo: `${i}-2`, numero_remito: rem, numero_parte: 2, fecha, total: 200, resta: 200 }),
      )
    }

    const todos = agruparCargos(cargos, [])
    expect(todos).toHaveLength(200)
    const pagina1 = todos.slice(0, 25)
    const pagina2 = todos.slice(25, 50)
    expect(pagina1).toHaveLength(25)
    expect(pagina2).toHaveLength(25)
    for (const g of [...pagina1, ...pagina2]) {
      if (g.tipo === 'factura') expect(g.partes).toHaveLength(2)
    }
  })
})
