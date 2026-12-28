import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import ControlDePreciosPage from './page'
import * as sessionModule from '@/lib/dal/session'
import * as guardModule from '@/lib/dal/guard'
import * as resolucionDal from '@/lib/dal/precios/resolucion'
import * as cotizacionDal from '@/lib/dal/precios/cotizacion'
import * as reglaDal from '@/lib/dal/precios/regla'
import * as categoriaDal from '@/lib/dal/inventario/categoria'
import * as productoDal from '@/lib/dal/inventario/producto'
import * as codigoDal from '@/lib/dal/inventario/codigo'
import type { ControlPreciosRow, ReglaPrecioRow } from '@/lib/types/precios'

const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})

vi.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}))

vi.mock('@/components/shell/Topbar', () => ({
  Topbar: () => <div data-testid="topbar" />,
}))

let lastViewProps: Record<string, unknown> | null = null

vi.mock('./_components/ControlDePreciosView', () => ({
  ControlDePreciosView: (props: Record<string, unknown>) => {
    lastViewProps = props
    return <div data-testid="view" />
  },
}))

describe('ControlDePreciosPage (Server Component)', () => {
  const dummySession = {
    tenantId: 't-1',
    user: { id: 'u-1' },
    role: 'dueño',
    permissions: ['precios.ver', 'precios.editar', 'inventario.ver_costos', 'precios.ver_margenes'],
  } as unknown as Awaited<ReturnType<typeof sessionModule.verifySession>>

  const validUuid = '11111111-1111-4111-8111-111111111111'

  const mockRows: ControlPreciosRow[] = [
    {
      id_producto: 'p-1',
      nombre: 'P1',
      sku: 'SKU1',
      categoria_nombre: 'Cat 1',
      costo_vigente: 100,
      precio_venta: 200,
      precio_venta_resuelto_at: null,
      precio_venta_desactualizado: false,
      regla_margen_nombre: 'Regla A',
      id_regla_margen_resuelta: validUuid,
      precio_proyectado: 200,
      diferencia_pct: 0,
      estado: 'calculado',
      motivo: null,
      tipo: 'nada',
    },
  ]

  beforeEach(() => {
    vi.clearAllMocks()
    lastViewProps = null
    vi.spyOn(sessionModule, 'verifySession').mockResolvedValue(dummySession)
    vi.spyOn(guardModule, 'hasPermission').mockReturnValue(true)
    vi.spyOn(guardModule, 'hasModuleAccess').mockReturnValue(true)
    vi.spyOn(resolucionDal, 'listControlPreciosPaginado').mockResolvedValue({
      rows: mockRows,
      total: 1,
    })
    vi.spyOn(cotizacionDal, 'countProductosCostoUsdVigentes').mockResolvedValue(null)
    vi.spyOn(reglaDal, 'listReglasPrecio').mockResolvedValue([])
    vi.spyOn(reglaDal, 'getReglaPrecio').mockResolvedValue({
      id_regla: validUuid,
      nombre: 'Regla Test',
    } as unknown as ReglaPrecioRow)
    vi.spyOn(categoriaDal, 'listCategoriasActivas').mockResolvedValue([])
    vi.spyOn(productoDal, 'listProductosParaBuscador').mockResolvedValue([])
    vi.spyOn(codigoDal, 'resolverCodigo').mockResolvedValue(null)
  })

  it('usa filtro pendientes por defecto cuando no hay parámetro regla', async () => {
    render(await ControlDePreciosPage({
      searchParams: Promise.resolve({}),
    }))

    expect(resolucionDal.listControlPreciosPaginado).toHaveBeenCalledWith(
      expect.objectContaining({ filtro: 'pendientes', pagina: 1, tamano: 50 }),
    )
    expect(reglaDal.listReglasPrecio).toHaveBeenCalledWith({
      tipoRegla: 'margen',
      incluirBaja: false,
    })
    expect(lastViewProps?.rows).toHaveLength(1)
    expect(lastViewProps?.regla).toBeUndefined()
    expect(lastViewProps?.aviso).toBeUndefined()
    expect(lastViewProps?.puedeAplicar).toBe(true)
  })

  it('ignora regla si no es un UUID válido (N1) o es un array', async () => {
    render(await ControlDePreciosPage({
      searchParams: Promise.resolve({ regla: 'invalido' }),
    }))
    expect(lastViewProps?.regla).toBeUndefined()

    render(await ControlDePreciosPage({
      searchParams: Promise.resolve({ regla: [validUuid, 'otro'] }),
    }))
    expect(lastViewProps?.regla).toBeUndefined()
  })

  it('filtra por regla con filtro=todos por defecto cuando ?regla= es válida', async () => {
    render(await ControlDePreciosPage({
      searchParams: Promise.resolve({ regla: validUuid }),
    }))

    expect(resolucionDal.listControlPreciosPaginado).toHaveBeenCalledWith(
      expect.objectContaining({ idRegla: validUuid, filtro: 'todos' }),
    )
    expect(lastViewProps?.regla).toEqual({ id: validUuid, nombre: 'Regla Test' })
    expect(lastViewProps?.aviso).toBeUndefined()
  })

  it('N5: redirige a página 1 conservando filtros si la página está pasada del final', async () => {
    vi.spyOn(resolucionDal, 'listControlPreciosPaginado').mockResolvedValueOnce({
      rows: [],
      total: 0,
    })

    await expect(
      ControlDePreciosPage({
        searchParams: Promise.resolve({ pagina: '5', q: 'remera', filtro: 'todos' }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT:/precios/control?q=remera&filtro=todos')
  })

  it('devuelve lista vacía y aviso si el usuario no tiene permiso ver_margenes', async () => {
    vi.spyOn(guardModule, 'hasModuleAccess').mockImplementation((_sess, mod, acc) => {
      if (mod === 'precios' && acc === 'ver_margenes') return false
      return true
    })

    render(await ControlDePreciosPage({
      searchParams: Promise.resolve({ regla: validUuid }),
    }))

    expect(lastViewProps?.rows).toEqual([])
    expect(lastViewProps?.regla).toBeUndefined()
    expect(lastViewProps?.aviso).toBe('No tenés permiso para ver reglas de margen.')
    expect(lastViewProps?.puedeAplicar).toBe(false)
  })

  it('devuelve lista vacía y aviso si la regla no existe en la base (N2)', async () => {
    vi.spyOn(reglaDal, 'getReglaPrecio').mockResolvedValue(null)

    render(await ControlDePreciosPage({
      searchParams: Promise.resolve({ regla: validUuid }),
    }))

    expect(lastViewProps?.rows).toEqual([])
    expect(lastViewProps?.regla).toBeUndefined()
    expect(lastViewProps?.aviso).toBe('Esa regla ya no existe.')
  })
})
