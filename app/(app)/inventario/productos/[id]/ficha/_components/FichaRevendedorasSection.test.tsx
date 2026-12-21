import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FichaRevendedorasSection } from './FichaRevendedorasSection'

describe('FichaRevendedorasSection', () => {
  it('si está todo en el local no muestra nada', () => {
    const { container } = render(<FichaRevendedorasSection tenencias={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('dice quién tiene el producto, cuántas unidades y lleva a sus prendas', () => {
    render(
      <FichaRevendedorasSection
        tenencias={[
          { id_revendedora: 'rev-1', nombre: 'Ana', apellido: 'Paz', cantidad: 2 },
          { id_revendedora: 'rev-2', nombre: 'Luis', apellido: 'Sosa', cantidad: 1 },
        ]}
      />,
    )
    expect(screen.getByRole('row', { name: /Ana Paz 2/ })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Luis Sosa 1/ })).toBeInTheDocument()
    expect(screen.getByText('3 unidades')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Ver prendas' })[0]).toHaveAttribute(
      'href',
      '/revendedores/rev-1/en-poder',
    )
  })
})
