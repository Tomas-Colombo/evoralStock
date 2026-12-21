import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setAnchoTicketAction } from '../actions'
import { ConfiguracionTicketCard } from './ConfiguracionTicketCard'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
const toast = { success: vi.fn(), error: vi.fn() }
vi.mock('@/components/ui/Toast', () => ({ useToast: () => toast }))
vi.mock('../actions', () => ({ setAnchoTicketAction: vi.fn() }))

const boton = () => screen.getByRole('button', { name: 'Guardar ancho' })

describe('ConfiguracionTicketCard', () => {
  beforeEach(() => vi.clearAllMocks())

  it('guarda el ancho elegido como número', async () => {
    vi.mocked(setAnchoTicketAction).mockResolvedValue({ ok: true })
    render(<ConfiguracionTicketCard inicial={80} canEdit />)
    expect(boton()).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Ancho del rollo'), { target: { value: '58' } })
    fireEvent.click(boton())

    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    expect(setAnchoTicketAction).toHaveBeenCalledWith({ anchoMm: 58 })
  })

  it('sin permiso se ve el ancho pero no se puede cambiar', () => {
    render(<ConfiguracionTicketCard inicial={58} canEdit={false} />)
    expect(screen.getByLabelText('Ancho del rollo')).toHaveValue('58')
    expect(screen.getByLabelText('Ancho del rollo')).toBeDisabled()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
