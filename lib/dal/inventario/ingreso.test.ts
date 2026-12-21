import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createServerClient } from '../supabase'
import { listIngresosConResumen } from './ingreso'

vi.mock('../supabase', () => ({ createServerClient: vi.fn() }))

type Respuesta = { data: unknown; count: number | null; error: { code: string; message: string } | null }

/** Query encadenable que anota cada paso y resuelve con `respuesta`. */
function mockQuery(respuesta: Respuesta) {
  const pasos: unknown[][] = []
  const query: unknown = new Proxy(
    {},
    {
      get(_t, metodo: string) {
        if (metodo === 'then') return (ok: (r: Respuesta) => unknown) => ok(respuesta)
        return (...args: unknown[]) => {
          pasos.push([metodo, ...args])
          return query
        }
      },
    },
  )
  vi.mocked(createServerClient).mockResolvedValue({ from: () => query } as never)
  return pasos
}

const VACIA: Respuesta = { data: [], count: 0, error: null }

describe('listIngresosConResumen', () => {
  beforeEach(() => vi.clearAllMocks())

  it('sin filtros solo oculta los cancelados', async () => {
    const pasos = mockQuery(VACIA)
    await listIngresosConResumen()
    expect(pasos.filter(([m]) => ['is', 'eq', 'gte', 'lt', 'ilike'].includes(m as string))).toEqual([
      ['is', 'cancelado_at', null],
    ])
  })

  it('aplica cada filtro, incluido estado = borrador (false)', async () => {
    const pasos = mockQuery(VACIA)
    await listIngresosConResumen({
      desde: 'D',
      hastaExclusivo: 'H',
      idProveedor: 'P',
      tipoIngreso: 'compra',
      confirmado: false,
      remito: '10%',
    })
    expect(pasos).toEqual(
      expect.arrayContaining([
        ['gte', 'fecha', 'D'],
        ['lt', 'fecha', 'H'],
        ['eq', 'id_proveedor', 'P'],
        ['eq', 'tipo_ingreso', 'compra'],
        ['eq', 'confirmado', false],
      ]),
    )
    // El % que tipea la persona es texto, no comodín.
    expect(pasos.find(([m]) => m === 'ilike')).toEqual(['ilike', 'numero_remito', '%10\\%%'])
  })

  it('pagina con un orden que no repite ni saltea filas de la misma fecha', async () => {
    const pasos = mockQuery(VACIA)
    await listIngresosConResumen({ page: 3, pageSize: 20 })
    expect(pasos.filter(([m]) => m === 'order').map(([, col]) => col)).toEqual(['fecha', 'id_ingreso'])
    expect(pasos.at(-1)).toEqual(['range', 40, 59])
  })

  it('una página que ya no existe devuelve vacío en vez de romper la pantalla', async () => {
    mockQuery({ data: null, count: null, error: { code: 'PGRST103', message: 'range' } })
    await expect(listIngresosConResumen({ page: 9 })).resolves.toEqual({ rows: [], total: 0 })
  })

  it('cualquier otro error sí se propaga', async () => {
    mockQuery({ data: null, count: null, error: { code: '42501', message: 'denied' } })
    await expect(listIngresosConResumen()).rejects.toThrow('denied')
  })
})
