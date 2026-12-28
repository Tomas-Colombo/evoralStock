import { describe, expect, it, vi, beforeEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ReglasView } from './ReglasView'
import { VistaPreviaRegla } from './VistaPreviaRegla'
import type { ReglaPrecioRow } from '@/lib/types/precios'
import { impactoBajaReglaAction } from '../../_actions/reglas'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))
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
    render(<ReglasView initial={reglas} planesCuotas={[]} puedeVerMargenes={true} />)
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
    render(<ReglasView initial={[hacerRegla()]} planesCuotas={[]} puedeVerMargenes={true} />)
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
    render(<ReglasView initial={[reglas[0]]} planesCuotas={[]} puedeVerMargenes={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))
    expect(impactoBajaReglaAction).not.toHaveBeenCalled()
    expect(screen.getByText(/dejará de aplicarse\. Los precios ya guardados no cambian\./)).toBeInTheDocument()

    cleanup()
    render(<ReglasView initial={[reglas[1]]} planesCuotas={[]} puedeVerMargenes={true} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dar de baja' }))
    expect(impactoBajaReglaAction).not.toHaveBeenCalled()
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
