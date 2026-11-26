import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DatePicker } from './DatePicker'

describe('DatePicker', () => {
  it('opens the calendar popover when clicking the trigger and closes on Escape', async () => {
    const user = userEvent.setup()
    render(<DatePicker id="dp" value="2026-05-15" onChange={vi.fn()} />)

    const trigger = screen.getByRole('button')
    expect(trigger).toHaveTextContent('15/05/2026')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('dialog', { name: 'Elegir fecha' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
  })

  it('selects a day, calls onChange with YYYY-MM-DD, and closes', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<DatePicker value="2026-05-15" onChange={onChange} />)

    await user.click(screen.getByRole('button'))
    await user.click(screen.getByRole('button', { name: '20 de mayo de 2026' }))

    expect(onChange).toHaveBeenCalledWith('2026-05-20')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('disables days outside min and max bounds', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DatePicker
        value="2026-05-15"
        min="2026-05-10"
        max="2026-05-20"
        onChange={onChange}
      />,
    )

    await user.click(screen.getByRole('button'))

    const beforeMin = screen.getByRole('button', { name: '9 de mayo de 2026' })
    const atMin = screen.getByRole('button', { name: '10 de mayo de 2026' })
    const atMax = screen.getByRole('button', { name: '20 de mayo de 2026' })
    const afterMax = screen.getByRole('button', { name: '21 de mayo de 2026' })

    expect(beforeMin).toBeDisabled()
    expect(atMin).not.toBeDisabled()
    expect(atMax).not.toBeDisabled()
    expect(afterMax).toBeDisabled()

    await user.click(beforeMin)
    await user.click(afterMax)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('supports mode="month" with YYYY-MM values and min/max bounds', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DatePicker
        mode="month"
        value="2026-05"
        min="2026-03"
        max="2026-08"
        onChange={onChange}
      />,
    )

    const trigger = screen.getByRole('button')
    expect(trigger).toHaveTextContent('mayo 2026')

    await user.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Elegir mes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'feb' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'sep' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'jul' }))
    expect(onChange).toHaveBeenCalledWith('2026-07')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('supports mode="datetime", keeps popover open on day click, updates time, and closes on Listo', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DatePicker
        mode="datetime"
        value="2026-05-15T14:30"
        onChange={onChange}
      />,
    )

    const trigger = screen.getByRole('button')
    expect(trigger).toHaveTextContent('15/05/2026 14:30')

    await user.click(trigger)
    await user.click(screen.getByRole('button', { name: '18 de mayo de 2026' }))
    expect(onChange).toHaveBeenCalledWith('2026-05-18T14:30')
    expect(screen.getByRole('dialog', { name: 'Elegir fecha' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '09' } })
    expect(onChange).toHaveBeenCalledWith('2026-05-15T09:30')

    fireEvent.change(screen.getByLabelText('Minutos'), { target: { value: '45' } })
    expect(onChange).toHaveBeenCalledWith('2026-05-15T14:45')

    await user.click(screen.getByRole('button', { name: 'Listo' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
