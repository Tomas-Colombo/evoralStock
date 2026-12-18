import { describe, expect, it } from 'vitest'
import {
  anularVentaSchema,
  buscarVentasPorProductoSchema,
  buscarVentasPuntualSchema,
  cambiarItemVentaSchema,
  devolverItemVentaSchema,
  registrarVentaSchema,
} from './ventas'
import { falloDeValidacion } from './fallo'

const UUID = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'

describe('anularVentaSchema', () => {
  it('acepta anular sin motivo', () => {
    const r = anularVentaSchema.safeParse({ idVenta: UUID })
    expect(r.success && r.data.motivo).toBeUndefined()
  })

  it('recorta el motivo', () => {
    const r = anularVentaSchema.safeParse({ idVenta: UUID, motivo: '  se arrepintió  ' })
    expect(r.success && r.data.motivo).toBe('se arrepintió')
  })

  it('un motivo en blanco es lo mismo que no haber puesto motivo', () => {
    const r = anularVentaSchema.safeParse({ idVenta: UUID, motivo: '   ' })
    expect(r.success && r.data.motivo).toBeUndefined()
  })

  it('rechaza un motivo más largo que el tope', () => {
    // El `maxLength` del textarea es de la UI; el límite real vive acá.
    const r = anularVentaSchema.safeParse({ idVenta: UUID, motivo: 'x'.repeat(301) })
    expect(r.success).toBe(false)
    if (!r.success) expect(falloDeValidacion(r.error)).toEqual({ ok: false, reason: 'motivo-largo', campo: 'motivo' })
  })

  it('rechaza un id que no es uuid y campos de más', () => {
    expect(anularVentaSchema.safeParse({ idVenta: 'x' }).success).toBe(false)
    expect(
      anularVentaSchema.safeParse({ idVenta: UUID, idTenant: 'otro' }).success,
    ).toBe(false)
  })

  it('rechaza un motivo que no es string', () => {
    expect(anularVentaSchema.safeParse({ idVenta: UUID, motivo: 42 }).success).toBe(false)
  })
})

describe('anularVentaSchema — payload no objeto', () => {
  it('cae en payload-invalido', () => {
    const r = anularVentaSchema.safeParse('x')
    expect(r.success).toBe(false)
    if (!r.success) expect(falloDeValidacion(r.error)).toEqual({ ok: false, reason: 'payload-invalido' })
  })
})

describe('registrarVentaSchema', () => {
  it('acepta venta local válida por defecto', () => {
    const r = registrarVentaSchema.safeParse({
      lineas: [{ id_item: UUID }],
      formaPago: 'efectivo',
    })
    expect(r.success).toBe(true)
  })

  it('rechaza canal extra por strictObject', () => {
    const r = registrarVentaSchema.safeParse({
      lineas: [{ id_item: UUID }],
      formaPago: 'efectivo',
      canal: 'local',
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(falloDeValidacion(r.error)).toEqual({ ok: false, reason: 'campo-desconocido' })
    }
  })

  it('rechaza líneas vacías', () => {
    const r = registrarVentaSchema.safeParse({
      lineas: [],
      formaPago: 'efectivo',
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(falloDeValidacion(r.error)).toEqual({ ok: false, reason: 'lineas-vacias', campo: 'lineas' })
    }
  })

  it('rechaza campos desconocidos por strictObject', () => {
    const r = registrarVentaSchema.safeParse({
      lineas: [{ id_item: UUID }],
      formaPago: 'efectivo',
      hack: 'campo-extra',
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(falloDeValidacion(r.error)).toEqual({ ok: false, reason: 'campo-desconocido' })
    }
  })
})


describe('buscarVentasPuntualSchema', () => {
  it('rechaza menos de 3 caracteres', () => {
    expect(buscarVentasPuntualSchema.safeParse({ q: 'ab' }).success).toBe(false)
    expect(buscarVentasPuntualSchema.safeParse({ q: '  a  ' }).success).toBe(false)
  })

  it('acepta 3 o más caracteres y aplica cap por defecto de 20', () => {
    const r = buscarVentasPuntualSchema.safeParse({ q: '  Ana  ' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.q).toBe('Ana')
      expect(r.data.limite).toBe(20)
    }
  })

  it('rechaza límite mayor a 20', () => {
    expect(buscarVentasPuntualSchema.safeParse({ q: 'Ana', limite: 21 }).success).toBe(false)
  })
})

describe('buscarVentasPorProductoSchema', () => {
  it('acepta idItem uuid válido y aplica tope 20 por defecto', () => {
    const r = buscarVentasPorProductoSchema.safeParse({ idItem: UUID })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.idItem).toBe(UUID)
      expect(r.data.limite).toBe(20)
    }
  })

  it('acepta idProducto con o sin talle y recorta talle', () => {
    const r1 = buscarVentasPorProductoSchema.safeParse({ idProducto: UUID })
    expect(r1.success).toBe(true)

    const r2 = buscarVentasPorProductoSchema.safeParse({ idProducto: UUID, talle: ' M ', canal: 'local' })
    expect(r2.success).toBe(true)
    if (r2.success) {
      expect(r2.data.talle).toBe('M')
      expect(r2.data.canal).toBe('local')
    }
  })

  it('rechaza si faltan ambos, si vienen ambos o si viene talle con idItem', () => {
    expect(buscarVentasPorProductoSchema.safeParse({}).success).toBe(false)
    expect(buscarVentasPorProductoSchema.safeParse({ idItem: UUID, idProducto: UUID }).success).toBe(false)
    expect(buscarVentasPorProductoSchema.safeParse({ idItem: UUID, talle: 'M' }).success).toBe(false)
  })

  it('rechaza uuids inválidos, campos extra (strictObject) y límite mayor a 20', () => {
    expect(buscarVentasPorProductoSchema.safeParse({ idItem: 'no-uuid' }).success).toBe(false)
    expect(buscarVentasPorProductoSchema.safeParse({ idProducto: 'no-uuid' }).success).toBe(false)
    expect(buscarVentasPorProductoSchema.safeParse({ idProducto: UUID, extra: 1 }).success).toBe(false)
    expect(buscarVentasPorProductoSchema.safeParse({ idProducto: UUID, limite: 21 }).success).toBe(false)
  })
})

describe('devolverItemVentaSchema', () => {
  it('usa fallada: false por defecto y acepta fallada: true', () => {
    const rDef = devolverItemVentaSchema.safeParse({
      idDetalleVenta: UUID,
      idVenta: UUID,
    })
    expect(rDef.success).toBe(true)
    if (rDef.success) expect(rDef.data.fallada).toBe(false)

    const rTrue = devolverItemVentaSchema.safeParse({
      idDetalleVenta: UUID,
      idVenta: UUID,
      fallada: true,
    })
    expect(rTrue.success).toBe(true)
    if (rTrue.success) expect(rTrue.data.fallada).toBe(true)
  })

  it('rechaza fallada no booleana y campo extra (strictObject)', () => {
    const rNoBool = devolverItemVentaSchema.safeParse({
      idDetalleVenta: UUID,
      idVenta: UUID,
      fallada: 'devuelto_cliente',
    })
    expect(rNoBool.success).toBe(false)

    const rExtra = devolverItemVentaSchema.safeParse({
      idDetalleVenta: UUID,
      idVenta: UUID,
      estado_destino: 'devuelto_cliente',
    })
    expect(rExtra.success).toBe(false)
    if (!rExtra.success) {
      expect(falloDeValidacion(rExtra.error)).toEqual({ ok: false, reason: 'campo-desconocido' })
    }
  })
})

describe('cambiarItemVentaSchema', () => {
  it('usa fallada: false por defecto y acepta fallada: true', () => {
    const rDef = cambiarItemVentaSchema.safeParse({
      idDetalleOriginal: UUID,
      idItemEntregado: UUID,
      idVenta: UUID,
    })
    expect(rDef.success).toBe(true)
    if (rDef.success) expect(rDef.data.fallada).toBe(false)

    const rTrue = cambiarItemVentaSchema.safeParse({
      idDetalleOriginal: UUID,
      idItemEntregado: UUID,
      idVenta: UUID,
      fallada: true,
    })
    expect(rTrue.success).toBe(true)
    if (rTrue.success) expect(rTrue.data.fallada).toBe(true)
  })

  it('rechaza fallada no booleana y campo extra (strictObject)', () => {
    const rNoBool = cambiarItemVentaSchema.safeParse({
      idDetalleOriginal: UUID,
      idItemEntregado: UUID,
      idVenta: UUID,
      fallada: 1,
    })
    expect(rNoBool.success).toBe(false)

    const rExtra = cambiarItemVentaSchema.safeParse({
      idDetalleOriginal: UUID,
      idItemEntregado: UUID,
      idVenta: UUID,
      estado_original: 'devuelto_cliente',
    })
    expect(rExtra.success).toBe(false)
    if (!rExtra.success) {
      expect(falloDeValidacion(rExtra.error)).toEqual({ ok: false, reason: 'campo-desconocido' })
    }
  })
})
