import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StructuredSpells } from './StructuredSpells'
import { newSpell } from './spellEntries'

afterEach(cleanup)

const spells = [
  {
    ...newSpell('Fireball', 3),
    damage: '8d6 fire',
    range: '150 ft.',
    description: 'A bright streak.',
  },
  newSpell('Light', 0),
]

describe('StructuredSpells', () => {
  it('shows nothing without spells', () => {
    const { container } = render(<StructuredSpells spells={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('groups spells by level with their facts and a folded description', async () => {
    render(<StructuredSpells characterId="c1" spells={spells} />)
    const cantrips = screen.getByRole('region', { name: 'Cantrips' })
    expect(within(cantrips).getByText('Light')).toBeInTheDocument()
    const third = screen.getByRole('region', { name: '3rd level' })
    expect(within(third).getByText('150 ft.')).toBeInTheDocument()
    expect(within(third).getByText('A bright streak.')).not.toBeVisible()
    await userEvent.setup().click(within(third).getByText('Description'))
    expect(within(third).getByText('A bright streak.')).toBeVisible()
  })

  it('offers a roll for the damage, but only where rolling is allowed', () => {
    render(<StructuredSpells characterId="c1" spells={spells} />)
    expect(
      screen.getByRole('button', { name: 'Roll Fireball damage, 8d6 fire' }),
    ).toBeInTheDocument()
    cleanup()
    render(<StructuredSpells characterId={null} rollable={false} spells={spells} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('8d6 fire')).toBeInTheDocument()
  })

  it('marks prepared spells for readers', () => {
    render(<StructuredSpells spells={[{ ...newSpell('Shield', 1), prepared: true }]} />)
    expect(screen.getByText('Prepared')).toBeInTheDocument()
  })

  it('casts at the spell’s level, or a higher one picked from the slots left', async () => {
    const onCast = vi.fn()
    const onTogglePrepared = vi.fn()
    const user = userEvent.setup()
    render(
      <StructuredSpells
        slots={{
          max: { '3': 2, '5': 1 },
          slots: { used: {}, casts: {} },
          onCast,
          onChange: vi.fn(),
          onTogglePrepared,
        }}
        spells={spells}
      />,
    )
    const third = screen.getByRole('region', { name: '3rd level' })
    await user.click(
      within(third).getByRole('button', { name: 'Cast Fireball with a 3rd level slot' }),
    )
    expect(onCast).toHaveBeenLastCalledWith('3', 'Fireball')
    await user.selectOptions(
      within(third).getByRole('combobox', { name: 'Slot level for Fireball' }),
      '5',
    )
    await user.click(
      within(third).getByRole('button', { name: 'Cast Fireball with a 5th level slot' }),
    )
    expect(onCast).toHaveBeenLastCalledWith('5', 'Fireball')
    await user.click(within(third).getByRole('button', { name: 'Fireball prepared' }))
    expect(onTogglePrepared).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fireball' }))
    const cantrips = screen.getByRole('region', { name: 'Cantrips' })
    expect(within(cantrips).queryByRole('button')).not.toBeInTheDocument()
    expect(within(cantrips).getByText('At will')).toBeInTheDocument()
  })

  it('heads each level with its slots, even a level with no spells', async () => {
    const onCast = vi.fn()
    const user = userEvent.setup()
    render(
      <StructuredSpells
        slots={{
          max: { '3': 2, '5': 1 },
          slots: { used: { '3': 1 }, casts: { '3': ['Fireball'] } },
          onCast,
          onChange: vi.fn(),
        }}
        spells={spells}
      />,
    )
    const third = screen.getByRole('region', { name: '3rd level' })
    expect(within(third).getByText('1 of 2 left')).toBeInTheDocument()
    expect(
      within(within(third).getByRole('list', { name: 'Spent 3rd level slots' })).getByText(
        'Fireball',
      ),
    ).toBeInTheDocument()
    const fifth = screen.getByRole('region', { name: '5th level' })
    expect(within(fifth).getByText('1 of 1 left')).toBeInTheDocument()
    await user.click(
      within(fifth).getByRole('button', { name: 'Spend a 5th level slot without naming a spell' }),
    )
    expect(onCast).toHaveBeenLastCalledWith('5')
  })

  it('says so when no slot is left for a spell, or the level has none', () => {
    render(
      <StructuredSpells
        slots={{ max: { '3': 1 }, slots: { used: { '3': 1 }, casts: {} }, onCast: vi.fn() }}
        spells={[...spells, newSpell('Shield', 1)]}
      />,
    )
    // Fireball's level is spent, and Shield could only be cast with that same 3rd level slot.
    expect(screen.getAllByText('No slots left')).toHaveLength(2)
    const first = screen.getByRole('region', { name: '1st level' })
    expect(within(first).getByText('No slots')).toBeInTheDocument()
  })
})
