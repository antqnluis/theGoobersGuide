import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SlotMeter, SpentSlots } from './SpellSlotTracker'

afterEach(cleanup)

const none = { used: {}, casts: {} }

describe('SlotMeter', () => {
  it('shows what is left, and only reads without handlers', () => {
    render(<SlotMeter level="1" max={{ '1': 4 }} slots={{ used: { '1': 1 }, casts: {} }} />)
    expect(screen.getByText('3 of 4 left')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    cleanup()
    render(<SlotMeter level="3" max={{ '3': 2 }} slots={{ used: { '3': 2 }, casts: {} }} />)
    expect(screen.getByText('All 2 used')).toBeInTheDocument()
  })

  it('spends a slot without naming a spell, and restores one', async () => {
    const onCast = vi.fn()
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(
      <SlotMeter
        level="1"
        max={{ '1': 3 }}
        onCast={onCast}
        onChange={onChange}
        slots={{ used: { '1': 3 }, casts: { '1': ['Shield', 'Magic Missile'] } }}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Restore a 1st level slot' }))
    expect(onChange).toHaveBeenLastCalledWith({
      used: { '1': 2 },
      casts: { '1': ['Shield', 'Magic Missile'] },
    })
    cleanup()
    render(
      <SlotMeter level="1" max={{ '1': 3 }} onCast={onCast} onChange={onChange} slots={none} />,
    )
    await user.click(
      screen.getByRole('button', { name: 'Spend a 1st level slot without naming a spell' }),
    )
    expect(onCast).toHaveBeenLastCalledWith('1')
  })

  it('strikes spent pips and disables what cannot be done', () => {
    const { container } = render(
      <SlotMeter
        level="1"
        max={{ '1': 2 }}
        onCast={vi.fn()}
        onChange={vi.fn()}
        slots={{ used: { '1': 2 }, casts: {} }}
      />,
    )
    expect(container.querySelectorAll('.slot-meter__pip[data-spent]')).toHaveLength(2)
    expect(
      screen.getByRole('button', { name: 'Spend a 1st level slot without naming a spell' }),
    ).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Restore a 1st level slot' })).toBeEnabled()
    cleanup()
    render(
      <SlotMeter
        disabled
        level="1"
        max={{ '1': 1 }}
        onCast={vi.fn()}
        onChange={vi.fn()}
        slots={none}
      />,
    )
    expect(
      screen.getByRole('button', { name: 'Spend a 1st level slot without naming a spell' }),
    ).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Long rest/ })).not.toBeInTheDocument()
  })
})

describe('SpentSlots', () => {
  it('names what each spent slot went to', () => {
    render(
      <SpentSlots
        level="3"
        max={{ '3': 2 }}
        slots={{ used: { '3': 2 }, casts: { '3': ['Fireball'] } }}
      />,
    )
    const third = screen.getByRole('list', { name: 'Spent 3rd level slots' })
    expect(within(third).getByText('Fireball')).toBeInTheDocument()
    expect(within(third).getByText('Used')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('shows nothing while no slot is spent', () => {
    const { container } = render(<SpentSlots level="1" max={{ '1': 2 }} slots={none} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('gives back the slot chosen', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(
      <SpentSlots
        level="1"
        max={{ '1': 3 }}
        onCast={vi.fn()}
        onChange={onChange}
        slots={{ used: { '1': 2 }, casts: { '1': ['Shield', 'Magic Missile'] } }}
      />,
    )
    await user.click(
      screen.getByRole('button', { name: 'Give back the 1st level slot used for Shield' }),
    )
    expect(onChange).toHaveBeenLastCalledWith({
      used: { '1': 1 },
      casts: { '1': ['Magic Missile'] },
    })
  })
})
