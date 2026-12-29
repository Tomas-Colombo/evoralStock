import { describe, expect, it, vi, beforeEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ReglasView } from './ReglasView'
import { VistaPreviaRegla } from './VistaPreviaRegla'
import type { ReglaPrecioRow } from '@/lib/types/precios'
import { bajaReglaAction, impactoBajaReglaAction } from '../../_actions/reglas'

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/components/ui/Toast', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}))
vi.mock('../../_actions/reglas', () => ({
  bajaReglaAction: vi.fn(),
  impactoBajaReglaAction: vi.fn(),
}))

function hacerRegla(over: Partial<ReglaPrecioRow> = {}): ReglaPrecioRow {
  return {
    id_regla: '123e4567-e89b-12d3-a456-426614174000',
    numero: 1,
    id_tenant: 't-1',
    nombre: 'Regla Test',
    tipo_regla: 'margen',
    tipo_valor: 'porcentaje',
    valor: 0.5,
    alcance: 'global',
    id_producto: null,
    id_categoria: null,
    id_proveedor: null,
    forma_pago: null,
    acumulable: false,
    prioridad: 0,
    fecha_inicio: null,
    fecha_hasta: null,
    fecha_baja: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

describe('ReglasView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('muestra centavos en monto/precio_fijo solo si los hay', () => {
    const reglas = [
      hacerRegla({ id_regla: 'r-1', nombre: 'Entero', tipo_valor: 'precio_fijo', valor: 29990 }),
      hacerRegla({ id_regla: 'r-2', nombre: 'Centavos', tipo_valor: 'precio_fijo', valor: 1666.58 }),
    ]
    render(<ReglasView rows={reglas} planesCuotas={[]} puedeVerMargenes={true} />)
    expect(screen.getByText('Precio fijo $ 29.990')).toBeInTheDocument()
    expect(screen.getByText('Precio fijo $ 1.666,58')).toBeInTheDocument()
  })

  it('confirmación de baja en margen con ver_margenes muestra cantidades con singular y plural correctos', async () => {
    vi.mocked(impactoBajaReglaAction).mockResolvedValueOnce({
      ok: true,
      data: {
        impacto: { quedan_sin_regla: 1, pasan_a_otra: 2, suben: 1, bajan: 0 },
      },
    })
    render(<ReglasView rows={[hacerRegla()]} planesCuotas={[]} puedeVerMargenes={true} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))

    await waitFor(() => {
      expect(
        screen.getByText(/1 queda sin regla, 2 pasan a otra regla, 1 sube, 0 bajan\./),
      ).toBeInTheDocument()
    })
  })

  it('confirmación de baja sin ver_margenes y en descuento no consulta impacto y muestra texto base', () => {
    const reglas = [
      hacerRegla({ id_regla: 'r-m', nombre: 'Margen', tipo_regla: 'margen' }),
      hacerRegla({ id_regla: 'r-d', nombre: 'Desc', tipo_regla: 'descuento' }),
    ]
    render(<ReglasView rows={[reglas[0]]} planesCuotas={[]} puedeVerMargenes={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))
    expect(impactoBajaReglaAction).not.toHaveBeenCalled()
    expect(screen.getByText(/dejará de aplicarse\. Los precios ya guardados no cambian\./)).toBeInTheDocument()

    cleanup()
    render(<ReglasView rows={[reglas[1]]} planesCuotas={[]} puedeVerMargenes={true} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))
    expect(impactoBajaReglaAction).not.toHaveBeenCalled()
  })
})

describe('ReglasView con una regla pedida', () => {
  const reglas = [hacerRegla({ id_regla: 'r-1', numero: 12 }), hacerRegla({ id_regla: 'r-2', numero: 7 })]

  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState(null, '', '/precios/reglas?regla=r-1&from=%2Fprecios')
  })

  it('resalta solo esa fila, que tiene el ancla del link', () => {
    const { container } = render(<ReglasView rows={reglas} idRegla="r-1" planesCuotas={[]} />)
    expect(container.querySelector('#regla-r-1')).toHaveAttribute('aria-current', 'true')
    expect(container.querySelector('#regla-r-2')).not.toHaveAttribute('aria-current')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('REQ-NR-04 N4: cambiar un filtro saca la regla de la URL y conserva el origen', () => {
    render(<ReglasView rows={reglas} idRegla="r-1" planesCuotas={[]} />)
    fireEvent.change(screen.getByLabelText('Alcance'), { target: { value: 'global' } })
    expect(router.push).toHaveBeenCalledWith('/precios/reglas?from=%2Fprecios&alcance=global', {
      scroll: false,
    })
  })

  it('REQ-NR-04 N4: dar de baja la regla pedida la saca de la URL', async () => {
    vi.mocked(bajaReglaAction).mockResolvedValueOnce({ ok: true })
    render(<ReglasView rows={[reglas[0]]} idRegla="r-1" planesCuotas={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sí, dar de baja' }))
    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith('/precios/reglas?from=%2Fprecios', { scroll: false }),
    )
  })
})

describe('ReglasView sin filas', () => {
  it('distingue el filtro sin resultados de la tienda sin reglas', () => {
    const { rerender } = render(<ReglasView rows={[]} planesCuotas={[]} alcance="producto" />)
    expect(screen.getByText('Ninguna regla coincide con el filtro.')).toBeInTheDocument()
    expect(screen.getByLabelText('Tipo')).toBeInTheDocument()
    expect(screen.getByLabelText('Alcance')).toHaveValue('producto')
    expect(screen.queryByText('Sin reglas configuradas')).not.toBeInTheDocument()

    rerender(<ReglasView rows={[]} planesCuotas={[]} />)
    expect(screen.getByText('Sin reglas configuradas')).toBeInTheDocument()
    expect(screen.queryByLabelText('Alcance')).not.toBeInTheDocument()
  })
})

describe('VistaPreviaRegla', () => {
  it('con precio fijo y sin costo a la vista no dice que no se puede calcular cuánto va a quedar', () => {
    render(
      <VistaPreviaRegla
        tipoRegla="margen"
        tipoValor="precio_fijo"
        costo={null}
        precioActual={25000}
        precioResultante={29990}
      />,
    )
    expect(
      screen.queryByText(/no se puede calcular cuánto va a quedar/i),
    ).not.toBeInTheDocument()
  })
})
