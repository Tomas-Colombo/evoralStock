import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { EscanearCodigoButton } from './EscanearCodigoButton'

vi.mock('@/components/inventario/QrScanner', () => ({
  QrScanner: ({
    onDetected,
    onClose,
  }: {
    onDetected: (code: string) => void
    onClose: () => void
  }) => (
    <div data-testid="qr-scanner-mock">
      <button type="button" onClick={() => onDetected('QR-TEST-123')}>
        Simular lectura
      </button>
      <button type="button" onClick={onClose}>
        Cerrar scanner
      </button>
    </div>
  ),
}))

describe('EscanearCodigoButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('abre el modal al hacer clic, al leer cierra el modal y pasa el código a onCodigo', () => {
    const onCodigo = vi.fn()
    render(<EscanearCodigoButton onCodigo={onCodigo} />)

    const boton = screen.getByRole('button', { name: 'Escanear código con cámara' })
    expect(boton).toHaveAttribute('type', 'button')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(boton)

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Escanear código')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Simular lectura' }))

    expect(onCodigo).toHaveBeenCalledTimes(1)
    expect(onCodigo).toHaveBeenCalledWith('QR-TEST-123')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('respeta la prop disabled y no abre el modal', () => {
    const onCodigo = vi.fn()
    render(<EscanearCodigoButton onCodigo={onCodigo} disabled />)

    const boton = screen.getByRole('button', { name: 'Escanear código con cámara' })
    expect(boton).toBeDisabled()

    fireEvent.click(boton)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onCodigo).not.toHaveBeenCalled()
  })
})
