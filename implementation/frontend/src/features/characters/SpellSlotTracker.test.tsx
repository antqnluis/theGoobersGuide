import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SpellSlotTracker } from './SpellSlotTracker'

afterEach(cleanup)

describe('SpellSlotTracker', () => {
  it('shows nothing without slots', () => {
    const { container } = render(<SpellSlotTracker max={{}} used={{}} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('shows what is left at each level, and only reads without a handler', () => {
    render(<SpellSlotTracker max={{ '1': 4, '3': 2 }} used={{ '1': 1 }} />)
    const slots = screen.getByRole('region', { name: 'Spell slots' })
    expect(within(slots).getByText('1st level')).toBeInTheDocument()
    expect(within(slots).getByText('3 of 4 left')).toBeInTheDocument()
    expect(within(slots).getByText('2 of 2 left')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('spends, restores, and takes a long rest', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<SpellSlotTracker max={{ '1': 2 }} onChange={onChange} used={{ '1': 1 }} />)

    await user.click(screen.getByRole('button', { name: 'Spend a 1st level slot' }))
    expect(onChange).toHaveBeenLastCalledWith({ '1': 2 })
    await user.click(screen.getByRole('button', { name: 'Restore a 1st level slot' }))
    expect(onChange).toHaveBeenLastCalledWith({})
    await user.click(screen.getByRole('button', { name: 'Long rest: restore all slots' }))
    expect(onChange).toHaveBeenLastCalledWith({})
  })

  it('disables what cannot be done', () => {
    render(<SpellSlotTracker max={{ '1': 1 }} onChange={vi.fn()} used={{ '1': 1 }} />)
    expect(screen.getByRole('button', { name: 'Spend a 1st level slot' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Restore a 1st level slot' })).toBeEnabled()
    cleanup()
    render(<SpellSlotTracker disabled max={{ '1': 1 }} onChange={vi.fn()} used={{}} />)
    expect(screen.getByRole('button', { name: 'Spend a 1st level slot' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Long rest: restore all slots' })).toBeDisabled()
  })
})
