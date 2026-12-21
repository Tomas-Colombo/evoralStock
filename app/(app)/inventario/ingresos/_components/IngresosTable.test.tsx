import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { IngresoConResumen } from '@/lib/types/inventario'
import { cancelarIngresoAction } from '../../_actions/ingresos'
import { IngresosTable } from './IngresosTable'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/inventario/ingresos',
  useSearchParams: () => new URLSearchParams(),
}))

const toast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({ useToast: () => toast }))
vi.mock('../../_actions/ingresos', () => ({ cancelarIngresoAction: vi.fn() }))

function ingreso(cambios: Partial<IngresoConResumen> = {}): IngresoConResumen {
  return {
    id_ingreso: 'ing-1',
    fecha: '2026-12-10T15:00:00Z',
    tipo_ingreso: 'compra',
    numero_remito: 'R-77',
    confirmado: true,
    cancelado_at: null,
    proveedor: { id_proveedor: 'prov-1', nombre: 'Textil Sur' },
    total_lineas: 2,
    total_cantidad: 5,
    total_costo: 1000,
    ...cambios,
  } as IngresoConResumen
}

function montar(props: Partial<React.ComponentProps<typeof IngresosTable>> = {}) {
  return render(
    <IngresosTable
      rows={[ingreso()]}
      page={1}
      pageSize={20}
      total={1}
      puedeVerCostos
      puedeEliminar
      {...props}
    />,
  )
}

const abrirDialogo = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))
  return screen.getByRole('dialog')
}

describe('IngresosTable', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Abrir y Eliminar se ven igual', () => {
    montar()
    const abrir = screen.getByRole('link', { name: 'Abrir' })
    const eliminar = screen.getByRole('button', { name: 'Eliminar' })
    for (const clase of abrir.className.split(' ')) expect(eliminar).toHaveClass(clase)
  })

  it('sin permiso no ofrece Eliminar', () => {
    montar({ puedeEliminar: false })
    expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Abrir' })).toBeInTheDocument()
  })

  it('en un ingreso confirmado explica que sale stock, cuántas unidades y de quién', () => {
    montar()
    const dialogo = abrirDialogo()
    expect(within(dialogo).getByText('Eliminar ingreso')).toBeInTheDocument()
    expect(dialogo).toHaveTextContent('Salen del stock las 5 unidades')
    expect(dialogo).toHaveTextContent('Textil Sur, remito R-77')
    expect(dialogo).toHaveTextContent('No se puede deshacer.')
    expect(cancelarIngresoAction).not.toHaveBeenCalled()
  })

  it('con una sola unidad concuerda en singular', () => {
    montar({ rows: [ingreso({ total_cantidad: 1 })] })
    expect(abrirDialogo()).toHaveTextContent('Sale del stock la unidad')
  })

  it('en un borrador aclara que el inventario no cambia', () => {
    montar({ rows: [ingreso({ confirmado: false, numero_remito: null, proveedor: null })] })
    const dialogo = abrirDialogo()
    expect(within(dialogo).getByText('Eliminar borrador')).toBeInTheDocument()
    expect(dialogo).toHaveTextContent('sin proveedor')
    expect(dialogo).toHaveTextContent('el inventario no cambia')
  })

  it('Volver no elimina; Eliminar manda el ingreso y cuenta qué se borró', async () => {
    vi.mocked(cancelarIngresoAction).mockResolvedValue({
      ok: true,
      data: { modo: 'confirmado', itemsBaja: 5, productosEliminados: 2 },
    } as Awaited<ReturnType<typeof cancelarIngresoAction>>)
    montar()

    fireEvent.click(within(abrirDialogo()).getByRole('button', { name: 'Volver' }))
    expect(cancelarIngresoAction).not.toHaveBeenCalled()

    fireEvent.click(within(abrirDialogo()).getByRole('button', { name: 'Eliminar' }))
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Ingreso eliminado',
        'Se eliminaron 5 ítem(s) y 2 producto(s) nuevo(s) del inventario',
      ),
    )
    expect(cancelarIngresoAction).toHaveBeenCalledWith({ idIngreso: 'ing-1' })
  })

  it('si el servidor lo rechaza muestra el motivo y no dice que se eliminó', async () => {
    vi.mocked(cancelarIngresoAction).mockResolvedValue({ ok: false, reason: 'no-permission' })
    montar()
    fireEvent.click(within(abrirDialogo()).getByRole('button', { name: 'Eliminar' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('No se pudo eliminar', expect.stringMatching(/\.$/)),
    )
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('distingue "sin coincidencias" de "todavía no hay ingresos"', () => {
    const { unmount } = montar({ rows: [], total: 0, hayFiltros: true })
    expect(screen.getByText('Ningún ingreso coincide con los filtros.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Limpiar filtros' })).toHaveAttribute(
      'href',
      '/inventario/ingresos',
    )
    unmount()

    montar({ rows: [], total: 0 })
    expect(screen.getByText('Sin ingresos registrados')).toBeInTheDocument()
  })
})
