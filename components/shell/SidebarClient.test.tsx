import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarClient } from './SidebarClient'

const ruta = { actual: '/ventas' }
vi.mock('next/navigation', () => ({ usePathname: () => ruta.actual }))
vi.mock('@/lib/auth/actions', () => ({ logoutAction: vi.fn() }))
vi.mock('@/components/theming/ThemeToggle', () => ({ ThemeToggle: () => null }))

const menu = () => (
  <SidebarClient
    groups={[{ label: 'GENERAL', items: [{ href: '/ventas', label: 'Ventas' }] }] as never}
    email="ana@tienda.test"
    rolNombre="Dueña"
    marca={{ nombre: 'Glam Joyas', logoUrl: null }}
  />
)
const abrir = () => screen.getByRole('button', { name: 'Abrir menú' })

describe('SidebarClient en el celular', () => {
  beforeEach(() => {
    ruta.actual = '/ventas'
  })

  it('el botón vive en una barra con lugar propio, no flotando sobre los campos', () => {
    render(menu())
    const barra = abrir().parentElement!
    expect(barra).toHaveClass('sticky', 'top-0', 'w-full', 'md:hidden')
    expect(barra).toHaveTextContent('Glam Joyas')
    for (const nodo of [abrir(), barra]) expect(nodo).not.toHaveClass('fixed')
  })

  it('la barra queda debajo de los popups', () => {
    render(menu())
    // Los popups usan z-50 (Modal, ConfirmDialog).
    const [, z] = abrir().parentElement!.className.match(/\bz-(\d+)\b/)!
    expect(Number(z)).toBeLessThan(50)
  })

  it('abre el cajón con las opciones y se cierra con Escape', () => {
    render(menu())
    fireEvent.click(abrir())
    const cajon = screen.getByRole('dialog', { name: 'Navegación' })
    expect(within(cajon).getByRole('link', { name: 'Ventas' })).toHaveAttribute('href', '/ventas')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('al cambiar de pantalla el cajón se cierra solo', () => {
    const { rerender } = render(menu())
    fireEvent.click(abrir())
    ruta.actual = '/inventario'
    rerender(menu())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([
    [30, true],
    [48, true],
    [0, false],
    [300, false],
  ])('al cambiar de pantalla con %i px de scroll, vuelve arriba: %s', (scroll, vuelve) => {
    // Hasta el alto de la barra Next no scrollea: el título quedaba tapado.
    const { rerender } = render(menu())
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(scroll)
    rerender(menu())
    expect(scrollTo).not.toHaveBeenCalled()
    ruta.actual = '/inventario'
    rerender(menu())
    expect(scrollTo.mock.calls).toEqual(vuelve ? [[0, 0]] : [])
    vi.restoreAllMocks()
  })
})
