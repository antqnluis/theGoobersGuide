import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newSpell } from './spellEntries'
import { SpellBookView } from './SpellBookView'

afterEach(cleanup)

const body = {
  spells: '',
  spell_slots: { '1': 2, '3': 1 },
  spell_list: [{ ...newSpell('Shield', 1), prepared: true }, newSpell('Cure Wounds', 1)],
}

describe('SpellBookView', () => {
  it('saves a cast spell into its slot and confirms it', async () => {
    const onChangeSlots = vi.fn().mockResolvedValue(true)
    const onNotice = vi.fn()
    const user = userEvent.setup()
    render(
      <SpellBookView
        body={body}
        characterId="c1"
        onChangeSlots={onChangeSlots}
        onNotice={onNotice}
        rollable
        slots={{ used: {}, casts: {} }}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Cast Shield with a 1st level slot' }))
    expect(onChangeSlots).toHaveBeenLastCalledWith({ '1': 1 }, { '1': ['Shield'] })
    await waitFor(() =>
      expect(onNotice).toHaveBeenLastCalledWith('Shield cast with a 1st level slot · 1 left'),
    )

    // Upcasting from the spell card.
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Slot level for Cure Wounds' }),
      '3',
    )
    await user.click(screen.getByRole('button', { name: 'Cast Cure Wounds with a 3rd level slot' }))
    expect(onChangeSlots).toHaveBeenLastCalledWith({ '3': 1 }, { '3': ['Cure Wounds'] })
  })

  it('confirms nothing when the save fails', async () => {
    const onChangeSlots = vi.fn().mockResolvedValue(false)
    const onNotice = vi.fn()
    const user = userEvent.setup()
    render(
      <SpellBookView
        body={body}
        characterId="c1"
        onChangeSlots={onChangeSlots}
        onNotice={onNotice}
        rollable
        slots={{ used: {}, casts: {} }}
      />,
    )
    await user.click(
      screen.getByRole('button', { name: 'Spend a 1st level slot without naming a spell' }),
    )
    expect(onChangeSlots).toHaveBeenCalled()
    expect(onNotice).not.toHaveBeenCalled()
  })
})
