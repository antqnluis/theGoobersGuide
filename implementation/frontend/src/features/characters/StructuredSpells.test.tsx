import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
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
})
