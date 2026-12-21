import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'
import { Modal } from './Modal'

/** jsdom has no layout: what can be pinned here is the sizing contract. */
function expectFitsVisibleArea(dialog: HTMLElement) {
  expect(dialog.className).toMatch(/max-h-\[calc\(100dvh-/)
  // `100vh` ignores the mobile address bar and hid the confirm button behind it.
  expect(dialog.className).not.toMatch(/100vh/)
  expect(dialog).toHaveClass('overflow-y-auto')
}

describe('Modal', () => {
  it('never grows past the visible area on phones', () => {
    render(<Modal open title="Sale" onClose={vi.fn()} footer={<button>Confirm</button>}>Body</Modal>)
    expectFitsVisibleArea(screen.getByRole('dialog'))
  })

  it('keeps the title and the actions in view while the body scrolls', () => {
    render(<Modal open title="Sale" onClose={vi.fn()} footer={<button>Confirm</button>}>Body</Modal>)
    expect(screen.getByRole('button', { name: 'Confirm' }).parentElement).toHaveClass(
      'sticky', 'bottom-0', 'bg-card',
    )
    expect(screen.getByRole('heading', { name: 'Sale' }).parentElement).toHaveClass(
      'sticky', 'top-0', 'bg-card',
    )
    expect(screen.getByText('Body')).not.toHaveClass('sticky')
  })

  it('closes on Escape, the X and the backdrop, but not on a click inside', () => {
    const onClose = vi.fn()
    render(<Modal open title="Sale" onClose={onClose}>Body</Modal>)
    fireEvent.click(screen.getByText('Body'))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    fireEvent.click(screen.getByRole('dialog').parentElement!)
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('ConfirmDialog follows the same height rule', () => {
    render(<ConfirmDialog open title="Sure?" onConfirm={vi.fn()} onCancel={vi.fn()} />)
    expectFitsVisibleArea(screen.getByRole('dialog'))
  })
})
