import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RevendedorasPanelView } from './RevendedorasPanelView'
import type { PanelRevendedoraRow } from '@/lib/types/revendedoras'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/revendedores',
  useSearchParams: () => new URLSearchParams(),
}))

function fila(override: Partial<PanelRevendedoraRow> = {}): PanelRevendedoraRow {
  return {
    id_revendedora: 'rev-1',
    nombre: 'Ana',
    apellido: 'Pérez',
    email: 'ana@test.com',
    telefono: null,
    activo: true,
    estado_cuenta: 'al_dia',
    items_en_poder: 3,
    monto_en_poder: 15000,
    vendido_periodo: 0,
    comision_liquidada: 0,
    comision_estimada: 0,
    adeudado: 0,
    fecha_ultima_venta: null,
    declaraciones_pendientes: 0,
    total_filas: 1,
    kpi_en_poder: 3,
    kpi_en_local: 0,
    kpi_adeudado_total: 0,
    kpi_liquidaciones_pendientes_monto: 0,
    kpi_liquidaciones_pendientes_cant: 0,
    ...override,
  }
}

const FILTROS_BASE = {
  estado: 'activa' as const,
  cuenta: 'todos' as const,
  orden: 'nombre',
  page: 1,
}

describe('RevendedorasPanelView', () => {
  it('muestra las acciones en orden Devolver, Asignar, Liquidar', () => {
    render(
      <RevendedorasPanelView
        data={[fila({ items_en_poder: 2 })]}
        total={1}
        canAsignar={true}
        canDevolver={true}
        canLiquidar={true}
        filtros={FILTROS_BASE}
      />,
    )

    const row = screen.getByRole('row', { name: /Ana Pérez/ })
    const links = within(row)
      .getAllByRole('link')
      .filter((el) => ['Devolver', 'Asignar', 'Liquidar'].includes(el.textContent ?? ''))

    expect(links.map((l) => l.textContent)).toEqual(['Devolver', 'Asignar', 'Liquidar'])
  })

  it('deja el hueco invisible primero cuando no hay mercadería para devolver', () => {
    const { container } = render(
      <RevendedorasPanelView
        data={[fila({ items_en_poder: 0 })]}
        total={1}
        canAsignar={true}
        canDevolver={true}
        canLiquidar={true}
        filtros={FILTROS_BASE}
      />,
    )

    const row = screen.getByRole('row', { name: /Ana Pérez/ })
    const accionesContainer = row.querySelector('td:last-child > div')
    expect(accionesContainer).not.toBeNull()

    const hijos = Array.from(accionesContainer!.children)
    expect(hijos.map((el) => el.textContent)).toEqual(['Devolver', 'Asignar', 'Liquidar'])
    expect(hijos[0].tagName).toBe('SPAN')
    expect(hijos[0]).toHaveAttribute('aria-hidden', 'true')
    expect(hijos[0].className).toContain('invisible')
    expect(hijos[1].tagName).toBe('A')
    expect(hijos[2].tagName).toBe('A')
    expect(container).toBeTruthy()
  })
})
