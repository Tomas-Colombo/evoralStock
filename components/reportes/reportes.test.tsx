import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { resumenKpis } from './BloqueResumen'
import { BloqueGanancia } from './BloqueGanancia'
import { BloqueMovimientoPlata } from './BloqueMovimientoPlata'
import { GraficoTendencia } from './GraficoTendencia'
import { BloqueCobrar } from './BloqueCobrar'
import { BloqueError } from './BloqueError'

import { BloqueRevendedoras } from './BloqueRevendedoras'
import { fireEvent } from '@testing-library/react'
import {
  crearCuentasPorCobrar,
  crearCumplimientoObjetivos,
  crearFinanzasFlujo,
  crearFinanzasPosicion,
  crearFinanzasPresupuesto,
  crearFinanzasRanking,
  crearFinanzasResultados,
  crearFinanzasSerieMensual,
  crearPerfilRevendedora,
  crearResumenCanal,
} from '@/tests/factories/reportes'

describe('Componentes de Reportes (Bloques 1-5)', () => {
  const mockResultados = crearFinanzasResultados()
  const mockFlujo = crearFinanzasFlujo({ por_acreditar: { MercadoPago: 500 } })
  const mockPorCobrar = crearCuentasPorCobrar({ vencido: 1000 })
  const mockPosicion = crearFinanzasPosicion({ por_cobrar: mockPorCobrar })

  it('arma los KPIs del resumen', () => {
    const kpis = resumenKpis({
      resultados: mockResultados,
      resultadosPrev: null,
      flujo: mockFlujo,
      flujoPrev: null,
      posicion: mockPosicion,
      tieneGastos: true,
    })
    expect(kpis.map((k) => k.label)).toEqual([
      'Vendiste',
      'Te quedó de ganancia',
      'Entró a caja',
      'Te deben',
    ])
  })

  it('renderiza BloqueGanancia', () => {
    render(<BloqueGanancia resultados={mockResultados} desde="2026-10-01" hasta="2026-10-31" tieneGastos={true} />)
    expect(screen.getByText('Cómo se arma tu ganancia')).toBeDefined()
    expect(screen.getByText('Vendiste (neto)')).toBeDefined()
    expect(screen.getByText('Menos costo de mercadería')).toBeDefined()
  })

  it('BloqueGanancia muestra cada resta entre lo vendido y la ganancia final', () => {
    render(
      <BloqueGanancia
        resultados={crearFinanzasResultados({ costo_cobro: 30, comision_liquidada: 20, ganancia_final: 350 })}
        desde="2026-10-01"
        hasta="2026-10-31"
        tieneGastos={true}
      />,
    )
    const monto = (concepto: string) =>
      screen.getByText(concepto).closest('tr')!.lastElementChild!.textContent
    expect(monto('Menos costos de cobro')).toBe('-$ 30,00')
    expect(monto('Menos comisiones')).toBe('-$ 20,00')
    expect(monto('Ganancia antes de gastos')).toBe('$ 550,00')
    expect(monto('Ganancia final')).toBe('$ 350,00')
    expect(screen.queryByText('Menos incobrables')).toBeNull()
  })

  it('BloqueCobrar separa lo que deben las revendedoras', () => {
    render(
      <BloqueCobrar
        porCobrar={crearCuentasPorCobrar({ a_cobrar: 1500, revendedoras: 500, clientes_con_deuda: 2 })}
        puedeVerVentas={true}
      />,
    )
    expect(screen.getByText(/en cuotas de/).textContent?.replace(/\u00A0/g, ' ')).toBe(
      '$ 1.000 en cuotas de 2 clientes y $ 500 de revendedores.',
    )
  })

  it('GraficoTendencia dibuja la pérdida por debajo del cero', () => {
    const { container } = render(
      <GraficoTendencia
        serie={[crearFinanzasSerieMensual({ ventas_netas: 100, cobrado_neto: 80, ganancia_final: -50 })]}
        tieneGastos={true}
      />,
    )
    const [ventas, , ganancia] = [...container.querySelectorAll('svg rect')]
    const cero = Number(ventas.getAttribute('y')) + Number(ventas.getAttribute('height'))
    expect(Number(ganancia.getAttribute('y'))).toBeCloseTo(cero)
    expect(Number(ganancia.getAttribute('height'))).toBeGreaterThan(0)
  })

  it('renderiza BloqueMovimientoPlata', () => {
    const { rerender } = render(<BloqueMovimientoPlata flujo={mockFlujo} tieneGastos={true} tieneConsignacion={false} />)
    expect(screen.getByText('Movimientos de dinero')).toBeDefined()
    expect(screen.getByText('MercadoPago')).toBeDefined()
    expect(screen.queryByText('Pagos a proveedores')).toBeNull()

    rerender(<BloqueMovimientoPlata flujo={mockFlujo} tieneGastos={true} tieneConsignacion={true} />)
    expect(screen.getByText('Pagos a proveedores')).toBeDefined()
    expect(screen.getByText('Gastos operativos')).toBeDefined()
    expect(screen.getByText('Flujo neto del período')).toBeDefined()

    rerender(<BloqueMovimientoPlata flujo={mockFlujo} tieneGastos={false} tieneConsignacion={true} />)
    expect(screen.queryByText('Gastos operativos')).toBeNull()
    expect(screen.getByText('Flujo neto (antes de gastos)')).toBeDefined()
    expect(screen.getByText('$ 550,00')).toBeDefined()
  })

  it('renderiza GraficoTendencia (estado vacío si no hay serie)', () => {
    render(<GraficoTendencia serie={[]} tieneGastos={true} />)
    expect(screen.getByText('No hay datos para la tendencia.')).toBeDefined()
  })

  it('renderiza GraficoTendencia con serie', () => {
    const serieMock = [crearFinanzasSerieMensual()]
    render(<GraficoTendencia serie={serieMock} tieneGastos={true} />)
    expect(screen.getByRole('img')).toBeDefined()
  })

  it('renderiza BloqueCobrar', () => {
    render(<BloqueCobrar porCobrar={mockPorCobrar} puedeVerVentas={true} />)
    expect(screen.getByText('Lo que te deben')).toBeDefined()
    expect(screen.getByText('Cuotas vencidas')).toBeDefined()
    expect(screen.getByRole('link')).toBeDefined()
  })

  it('renderiza BloqueError aislado sin onRetry', () => {
    render(<BloqueError />)
    expect(screen.getByText('No pudimos cargar esto. Probá de nuevo en un momento.')).toBeDefined()
    expect(screen.queryByText('Reintentar')).toBeNull()
  })

  it('renderiza BloqueError con onRetry y ejecuta callback al hacer clic', () => {
    const retryFn = vi.fn()
    render(<BloqueError onRetry={retryFn} />)
    const btn = screen.getByText('Reintentar')
    expect(btn).toBeDefined()
    fireEvent.click(btn)
    expect(retryFn).toHaveBeenCalledTimes(1)
  })
})


import { BloqueMercaderia } from './BloqueMercaderia'
import { BloqueProveedores } from './BloqueProveedores'
import { BloqueGastos } from './BloqueGastos'
import { BloqueRanking } from './BloqueRanking'

// mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
  usePathname: () => '/reportes'
}))

describe('Componentes de Reportes (Bloques 6-9)', () => {
  const mockPosicion = crearFinanzasPosicion({
    mercaderia_terceros: 200,
    productos_sin_precio: 3,
    deuda_proveedores: 400,
    por_cobrar: null,
  })

  it('renderiza BloqueMercaderia', () => {
    const { rerender } = render(<BloqueMercaderia posicion={mockPosicion} tieneConsignacion={false} hrefSinPrecio="/precios?gprecio=sin_precio#ganancia" />)
    expect(screen.getByRole('link', { name: /Revisar/ })).toHaveAttribute('href', '/precios?gprecio=sin_precio#ganancia')
    expect(screen.getByText('Tu stock hoy')).toBeDefined()
    expect(screen.getByText('3 productos sin precio')).toBeDefined()
    expect(screen.queryByText('Mercadería de terceros')).toBeNull()

    rerender(<BloqueMercaderia posicion={mockPosicion} tieneConsignacion={true} hrefSinPrecio="/inventario?stock=sin_precio" />)
    expect(screen.getByText('Mercadería de terceros')).toBeDefined()
  })

  it('renderiza BloqueProveedores', () => {
    render(<BloqueProveedores posicion={mockPosicion} />)
    expect(screen.getByText('Lo que debés')).toBeDefined()
    expect(screen.getByText('A proveedores')).toBeDefined()
    expect(screen.getByText('Ver rendiciones →')).toBeDefined()
  })

  it('renderiza BloqueGastos', () => {
    const presupuestos = [crearFinanzasPresupuesto({ nombre: 'Alquiler' })]
    render(<BloqueGastos presupuestos={presupuestos} mesHasta="2026-10-31" />)
    expect(screen.getByText('Gastos vs. Presupuesto')).toBeDefined()
    expect(screen.getByText('Alquiler')).toBeDefined()
  })

  it('BloqueGastos marca lo excedido, pero no una categoría sin presupuesto', () => {
    render(
      <BloqueGastos
        presupuestos={[
          crearFinanzasPresupuesto({ id_categoria_gasto: 'a', nombre: 'Flete', gastado: 700, presupuesto_mensual: 0 }),
          crearFinanzasPresupuesto({ id_categoria_gasto: 'b', nombre: 'Luz', gastado: 1200, presupuesto_mensual: 1000 }),
        ]}
        mesHasta="2026-10-31"
      />,
    )
    const fila = (nombre: string) => screen.getByText(nombre).closest('li')!
    expect(fila('Flete').querySelector('.text-alerta-ink, .bg-alerta-ink')).toBeNull()
    expect(fila('Luz').querySelector('.text-alerta-ink')).not.toBeNull()
  })

  it('renderiza BloqueGastos vacío', () => {
    render(<BloqueGastos presupuestos={[]} mesHasta="2026-10-31" />)
    expect(screen.getByText('No hay gastos ni presupuestos cargados en este mes.')).toBeDefined()
  })

  it('renderiza BloqueRanking', () => {
    const ranking = [crearFinanzasRanking({ nombre: 'Remera' })]
    render(<BloqueRanking ranking={ranking} ordenActual="ganancia" />)
    expect(screen.getByText('Los que más rinden')).toBeDefined()
    expect(screen.getByText('Remera')).toBeDefined()
    expect(screen.getByText('Exportar Excel')).toBeDefined()
  })
})

describe('BloqueRevendedoras (Reportes)', () => {
  const mockResumenCanal = crearResumenCanal()

  const mockPerfiles = [
    crearPerfilRevendedora({ id_revendedora: 'rev-1', nombre: 'Lucía', apellido: 'Gómez', adeudado: 8000 }),
    crearPerfilRevendedora({
      id_revendedora: 'rev-2',
      nombre: 'Ana',
      apellido: 'Pérez',
      telefono: '11223355',
      email: 'ana@example.com',
      adeudado: 0,
      piezas_entregadas_historico: 12,
      rotacion_pct: 50,
    }),
  ]

  const mockObjetivos = [crearCumplimientoObjetivos({ id_revendedora: 'rev-1', nombre: 'Lucía', apellido: 'Gómez' })]

  it('renderiza resumen del canal y tabla de perfiles', () => {
    render(
      <BloqueRevendedoras
        resumenCanal={mockResumenCanal}
        perfiles={mockPerfiles}
        objetivos={mockObjetivos}
        desde="2026-10-01"
        hasta="2026-10-31"
      />
    )
    expect(screen.getByText('Canal Revendedor')).toBeDefined()
    expect(screen.getByText('Gómez, Lucía')).toBeDefined()
    expect(screen.getByText('Pérez, Ana')).toBeDefined()
    expect(screen.getByText('Exportar Excel')).toBeDefined()
  })

  it('exporta Excel aplicando negativo a saldos adeudados mayores a cero', async () => {
    let capturedBuffer: ArrayBuffer | null = null
    const createObjectURL = vi.fn().mockReturnValue('blob:http://localhost/xlsx-123')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })

    class MockBlob {
      constructor(content: BlobPart[]) {
        const part = content[0]
        if (part instanceof ArrayBuffer) {
          capturedBuffer = part
        }
      }
    }
    vi.stubGlobal('Blob', MockBlob)

    const clickMock = vi.fn()
    const origCreateElement = document.createElement.bind(document)
    const createElementSpy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      if (tagName === 'a') {
        return { click: clickMock, setAttribute: vi.fn(), href: '', download: '' } as unknown as HTMLElement
      }
      return origCreateElement(tagName)
    }) as unknown as typeof document.createElement)

    render(
      <BloqueRevendedoras
        resumenCanal={mockResumenCanal}
        perfiles={mockPerfiles}
        objetivos={mockObjetivos}
        desde="2026-10-01"
        hasta="2026-10-31"
      />
    )

    const exportBtn = screen.getByText('Exportar Excel')
    fireEvent.click(exportBtn)

    await vi.waitFor(
      () => {
        expect(clickMock).toHaveBeenCalled()
      },
      { timeout: 5000 },
    )

    expect(capturedBuffer).not.toBeNull()
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(capturedBuffer!)
    const ws = wb.getWorksheet('Revendedores')
    expect(ws).toBeDefined()

    // Fila 5: Lucía Gómez (adeudado 8000 -> -8000 en col 8)
    expect(ws!.getRow(5).getCell(1).value).toBe('Gómez, Lucía')
    expect(ws!.getRow(5).getCell(8).value).toBe(-8000)
    // Fila 6: Ana Pérez (adeudado 0 -> 0 en col 8)
    expect(ws!.getRow(6).getCell(8).value).toBe(0)

    createElementSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it('BloqueMovimientoPlata con cuenta corriente apagada y sin pagos conserva textos originales; con cuenta corriente o pagos > 0 muestra la fila nueva', async () => {
    const { crearFinanzasFlujo } = await import('@/tests/factories/reportes')
    const flujoBase = crearFinanzasFlujo({ pagos_cuenta_corriente: 0 })
    const { rerender } = render(
      <BloqueMovimientoPlata
        flujo={flujoBase}
        tieneGastos={true}
        tieneConsignacion={false}
        tieneCuentaCorriente={false}
      />,
    )
    expect(screen.getByText('Se asumen pagadas al recibirlas')).toBeDefined()
    expect(screen.queryByText('Pagos de cuenta corriente')).toBeNull()

    rerender(
      <BloqueMovimientoPlata
        flujo={{ ...flujoBase, pagos_cuenta_corriente: 500 }}
        tieneGastos={true}
        tieneConsignacion={false}
        tieneCuentaCorriente={false}
      />,
    )
    expect(screen.getByText('Compras al contado, pagadas al recibirlas')).toBeDefined()
    expect(screen.getByText('Pagos de cuenta corriente')).toBeDefined()
  })

  it('BloqueProveedores muestra consignación y cuenta corriente en secciones separadas', async () => {
    const { crearFinanzasPosicion } = await import('@/tests/factories/reportes')
    render(
      <BloqueProveedores
        posicion={crearFinanzasPosicion({ deuda_proveedores: 15000 })}
        tieneConsignacion={true}
        tieneCuentaCorriente={true}
        resumenCuentaCorriente={[
          { moneda: 'USD', saldo: 40, vencido: 40, sin_valorizar: 0 },
        ]}
      />,
    )
    expect(screen.getByText('A proveedores')).toBeDefined()
    expect(screen.getByText('Cuenta corriente')).toBeDefined()
    expect(screen.getByText('Ver rendiciones →')).toBeDefined()
    expect(screen.getByText('Ver cuenta corriente →')).toBeDefined()
  })

  it('BloqueProveedores: error en getResumenCuentaCorriente muestra error sin ocultar consignación', async () => {
    const { crearFinanzasPosicion } = await import('@/tests/factories/reportes')
    render(
      <BloqueProveedores
        posicion={crearFinanzasPosicion({ deuda_proveedores: 15000 })}
        tieneConsignacion={true}
        tieneCuentaCorriente={true}
        resumenCuentaCorriente={null}
        errorCuentaCorriente={true}
      />,
    )
    expect(screen.getByText('A proveedores')).toBeDefined()
    expect(screen.getByText('Ver rendiciones →')).toBeDefined()
    expect(
      screen.getByText('No se pudo cargar el saldo de cuenta corriente.'),
    ).toBeDefined()
  })

  it('BloqueProveedores: error en getPosicion muestra error en consignación sin ocultar cuenta corriente', () => {
    render(
      <BloqueProveedores
        posicion={null}
        errorConsignacion={true}
        tieneConsignacion={true}
        tieneCuentaCorriente={true}
        resumenCuentaCorriente={[
          { moneda: 'ARS', saldo: 5000, vencido: 0, sin_valorizar: 0 },
        ]}
      />,
    )
    expect(
      screen.getByText('No se pudo cargar la deuda por consignación.'),
    ).toBeDefined()
    expect(screen.getByText('Cuenta corriente')).toBeDefined()
    expect(screen.getByText('Al día')).toBeDefined()
  })

  it('BloqueProveedores: saldo negativo muestra (a favor) y con sin_valorizar > 0 no dice Al día', () => {
    render(
      <BloqueProveedores
        posicion={null}
        tieneConsignacion={false}
        tieneCuentaCorriente={true}
        resumenCuentaCorriente={[
          { moneda: 'USD', saldo: -25, vencido: 0, sin_valorizar: 2 },
        ]}
      />,
    )
    expect(screen.getByText('-US$ 25 (a favor)')).toBeDefined()
    expect(screen.getByText('2 sin valorizar')).toBeDefined()
    expect(screen.queryByText('Al día')).toBeNull()
  })
})

