import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SettingsView } from './SettingsView'

describe('SettingsView (smoke)', () => {
  it('renders profile info and the password change form', () => {
    render(<SettingsView email="user@example.com" roleName="Owner" />)

    expect(screen.getByText('user@example.com')).toBeInTheDocument()
    expect(screen.getByText('Owner')).toBeInTheDocument()
    expect(screen.getByLabelText('Contraseña actual')).toBeInTheDocument()
    expect(screen.getByLabelText('Nueva contraseña')).toBeInTheDocument()
    expect(screen.getByLabelText('Confirmar nueva contraseña')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /actualizar contraseña/i })).toBeInTheDocument()
  })
})
