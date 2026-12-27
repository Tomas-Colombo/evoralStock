import { describe, expect, it } from 'vitest'
import { createTenantWithUser, hasTestDb, signInAs, unwrapFixture } from './_helpers'

describe.skipIf(!hasTestDb)('00188 sp_listar_productos filtro de estado', () => {
  it('filtra activos, de baja, todos y mantiene compatibilidad con la firma de 5 argumentos', async () => {
    const f = await createTenantWithUser('sp-listar-estado')
    const sr = f.serviceRole
    const auth = await signInAs(f)

    const { data: catData, error: catErr } = await sr
      .from('categoria')
      .insert({ id_tenant: f.tenantId, nombre: 'Cat Test' })
      .select('id_categoria')
      .single()
    if (catErr || !catData) throw new Error(catErr?.message ?? 'sin categoría')

    const { data: prodActivo } = await sr
      .from('producto')
      .insert({
        id_tenant: f.tenantId,
        id_categoria: catData.id_categoria,
        nombre: 'Prod Activo Test',
        sku: 'ACT-01',
        activo: true,
      })
      .select('id_producto')
      .single()

    const { data: prodBaja } = await sr
      .from('producto')
      .insert({
        id_tenant: f.tenantId,
        id_categoria: catData.id_categoria,
        nombre: 'Prod Baja Test',
        sku: 'BAJ-01',
        activo: false,
      })
      .select('id_producto')
      .single()

    const idActivo = prodActivo!.id_producto
    const idBaja = prodBaja!.id_producto

    // Activos (p_solo_activos = true, p_solo_baja = false)
    const resActivos = unwrapFixture(
      'activos',
      await auth.rpc('sp_listar_productos', {
        p_search: null,
        p_id_categoria: null,
        p_solo_activos: true,
        p_limit: null,
        p_offset: 0,
        p_solo_baja: false,
      }),
    ) as { total: number; rows: Array<{ id_producto: string }> }
    expect(resActivos.rows.map((r) => r.id_producto)).toEqual([idActivo])

    // De baja (p_solo_activos = false, p_solo_baja = true)
    const resBaja = unwrapFixture(
      'baja',
      await auth.rpc('sp_listar_productos', {
        p_search: null,
        p_id_categoria: null,
        p_solo_activos: false,
        p_limit: null,
        p_offset: 0,
        p_solo_baja: true,
      }),
    ) as { total: number; rows: Array<{ id_producto: string }> }
    expect(resBaja.rows.map((r) => r.id_producto)).toEqual([idBaja])

    // Todos (p_solo_activos = false, p_solo_baja = false)
    const resTodos = unwrapFixture(
      'todos',
      await auth.rpc('sp_listar_productos', {
        p_search: null,
        p_id_categoria: null,
        p_solo_activos: false,
        p_limit: null,
        p_offset: 0,
        p_solo_baja: false,
      }),
    ) as { total: number; rows: Array<{ id_producto: string }> }
    expect(resTodos.rows.map((r) => r.id_producto).sort()).toEqual([idActivo, idBaja].sort())

    // Llamada vieja de 5 argumentos con nombre: mismo resultado que antes
    const resViejaActivos = unwrapFixture(
      'vieja-5-args-activos',
      await auth.rpc('sp_listar_productos', {
        p_search: null,
        p_id_categoria: null,
        p_solo_activos: true,
        p_limit: null,
        p_offset: 0,
      }),
    ) as { total: number; rows: Array<{ id_producto: string }> }
    expect(resViejaActivos.rows.map((r) => r.id_producto)).toEqual([idActivo])

    const resViejaTodos = unwrapFixture(
      'vieja-5-args-todos',
      await auth.rpc('sp_listar_productos', {
        p_search: null,
        p_id_categoria: null,
        p_solo_activos: false,
        p_limit: null,
        p_offset: 0,
      }),
    ) as { total: number; rows: Array<{ id_producto: string }> }
    expect(resViejaTodos.rows.map((r) => r.id_producto).sort()).toEqual([idActivo, idBaja].sort())
  })

  it('00197: filtra sin stock y por antigüedad de las unidades disponibles', async () => {
    const f = await createTenantWithUser('sp-listar-stock')
    const auth = await signInAs(f)
    const cat = unwrapFixture(
      'categoria',
      await f.serviceRole
        .from('categoria')
        .insert({ id_tenant: f.tenantId, nombre: 'Cat Stock' })
        .select('id_categoria')
        .single(),
    )
    const productos = unwrapFixture(
      'productos',
      await f.serviceRole
        .from('producto')
        .insert(
          ['Agotado', 'Nuevo', 'Repuesto', 'Viejo'].map((nombre) => ({
            id_tenant: f.tenantId,
            id_categoria: cat.id_categoria,
            nombre,
            precio_venta: nombre === 'Agotado' ? null : nombre === 'Nuevo' ? 0 : 1000,
          })),
        )
        .select('id_producto, nombre'),
    )
    const unidad = (nombre: string, dias: number, estado = 'disponible') => ({
      id_tenant: f.tenantId,
      id_producto: productos.find((p) => p.nombre === nombre)!.id_producto,
      qr_code: crypto.randomUUID(),
      tipo_ingreso: 'compra',
      estado_item: estado,
      fecha_ingreso: new Date(Date.now() - (dias * 24 + 1) * 3_600_000).toISOString(),
    })
    const { error } = await f.serviceRole.from('item_producto').insert([
      unidad('Agotado', 400, 'vendido'),
      unidad('Nuevo', 5),
      unidad('Repuesto', 5),
      unidad('Repuesto', 100),
      unidad('Viejo', 400),
    ])
    if (error) throw new Error(error.message)

    const listar = async (args: object) => {
      const res = unwrapFixture('listar', await auth.rpc('sp_listar_productos', args)) as {
        total: number
        rows: Array<{ nombre: string; dias_en_stock: number | null; stock_antiguo: number | null }>
      }
      return res
    }
    const sinStock = await listar({ p_sin_stock: true })
    expect(sinStock.rows.map((r) => r.nombre)).toEqual(['Agotado'])

    const sinPrecio = await listar({ p_sin_precio: true })
    expect(sinPrecio.rows.map((r) => r.nombre)).toEqual(['Agotado', 'Nuevo'])

    const viejos = await listar({ p_dias_minimos: 90, p_limit: 1 })
    expect(viejos.total).toBe(2)
    expect(viejos.rows.map((r) => [r.nombre, r.dias_en_stock])).toEqual([['Viejo', 400]])

    const segunda = await listar({ p_dias_minimos: 90, p_limit: 1, p_offset: 1 })
    expect(segunda.rows.map((r) => [r.nombre, r.stock_antiguo])).toEqual([['Repuesto', 1]])
  })
})
