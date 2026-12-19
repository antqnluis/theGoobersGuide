import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CharacterSheet, type SheetActions } from './CharacterSheet'
import { getCharacterSheet } from './characterService'
import { newSpell } from './spellEntries'
import { character, item, sheet, userId } from './characterTestData'
import { defaultSheetBody } from './characterValidation'
import { listCharacterItems } from './inventoryService'

vi.mock('./characterService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./characterService')>()),
  getCharacterSheet: vi.fn(),
}))
vi.mock('./inventoryService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./inventoryService')>()),
  listCharacterItems: vi.fn(),
}))

afterEach(cleanup)
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCharacterSheet).mockResolvedValue(sheet({ cp: 4, sp: 5, gp: 60 }))
  vi.mocked(listCharacterItems).mockResolvedValue([item({ id: 'rope', name: 'Rope' })])
})

function actions(overrides: Partial<SheetActions> = {}): SheetActions {
  return {
    saveVitals: vi.fn().mockResolvedValue(true),
    saveSlots: vi.fn().mockResolvedValue(true),
    saveSheet: vi.fn().mockResolvedValue(true),
    adjustCurrency: vi.fn().mockResolvedValue(true),
    addItem: vi.fn().mockResolvedValue(true),
    editItem: vi.fn().mockResolvedValue(true),
    changeItemFlag: vi.fn().mockResolvedValue(true),
    changeItemQuantity: vi.fn().mockResolvedValue(true),
    removeItem: vi.fn().mockResolvedValue(true),
    pendingAction: null,
    pendingCharacterId: null,
    pendingItemId: null,
    ...overrides,
  }
}

function renderSheet({
  readOnly,
  quickHp = false,
  sheetActions = actions(),
  withActions = true,
  onDirtyChange,
  onOpenSpells,
}: {
  readOnly: boolean
  quickHp?: boolean
  sheetActions?: SheetActions
  withActions?: boolean
  onDirtyChange?: (dirty: boolean) => void
  onOpenSpells?: () => void
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <CharacterSheet
        actions={withActions ? sheetActions : undefined}
        character={character()}
        onDirtyChange={onDirtyChange}
        onOpenSpells={onOpenSpells}
        quickHp={quickHp}
        readOnly={readOnly}
        userId={userId}
      />
    </QueryClientProvider>,
  )
  return { sheetActions, user: userEvent.setup() }
}

describe('Coins and Inventory sections', () => {
  it('has a tab for stats and for each other part of the sheet, in both owner views', async () => {
    for (const props of [{ readOnly: false }, { readOnly: true, quickHp: true }]) {
      renderSheet(props)
      const nav = await screen.findByRole('navigation', { name: 'Sheet sections' })
      expect(
        within(nav)
          .getAllByRole('button')
          .map((tab) => tab.textContent),
      ).toEqual(
        props.readOnly
          ? ['Stats', 'Coins', 'Inventory', 'Notes', 'Import and export']
          : ['Stats', 'Spells', 'Coins', 'Inventory', 'Notes', 'Import and export'],
      )
      cleanup()
    }
  })

  it('shows a page from its tab', async () => {
    const { user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Coins' }))
    expect(screen.getByRole('heading', { name: 'Coins' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Inventory' }))
    expect(screen.getByRole('heading', { name: 'Inventory' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Coins' })).not.toBeInTheDocument()
  })

  it.each([
    ['the display view', { readOnly: true, quickHp: true }],
    ['the edit view', { readOnly: false }],
  ])('is interactive for the owner in %s', async (_name, props) => {
    const { user } = renderSheet(props)
    await user.click(await screen.findByRole('button', { name: 'Coins' }))
    expect(await screen.findByRole('form', { name: 'Add or spend coins' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Inventory' }))
    expect(await screen.findByRole('button', { name: 'Add one Rope' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add item' })).toBeInTheDocument()
  })

  it('shows the purse from the sheet', async () => {
    const { user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Coins' }))
    expect(document.querySelector('[data-coin="gp"]')).toHaveTextContent('60 gp')
    expect(document.querySelector('[data-coin="sp"]')).toHaveTextContent('5 sp')
    expect(document.querySelector('[data-coin="cp"]')).toHaveTextContent('4 cp')
  })

  it('is read-only for someone else’s shared sheet', async () => {
    const { user } = renderSheet({ readOnly: true, withActions: false })
    await user.click(await screen.findByRole('button', { name: 'Coins' }))
    expect(screen.getByRole('heading', { name: 'Coins' })).toBeInTheDocument()
    expect(document.querySelector('[data-coin="gp"]')).toHaveTextContent('60 gp')
    expect(screen.queryByRole('form', { name: 'Add or spend coins' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Inventory' }))
    expect(await screen.findByText('Rope')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Inventory' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add item' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add one Rope' })).not.toBeInTheDocument()
  })

  it('does not ask for items when the sheet is hidden', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(null)
    renderSheet({ readOnly: true, withActions: false })
    expect(await screen.findByText('This sheet is no longer available.')).toBeInTheDocument()
    expect(listCharacterItems).not.toHaveBeenCalled()
  })

  it('shows the carrying capacity from Strength', async () => {
    renderSheet({ readOnly: true, withActions: false })
    expect(await screen.findByText(/of 150 lb/)).toBeInTheDocument()
  })
})

describe('Spells section', () => {
  it('is its own section, apart from features and notes', async () => {
    const { user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    expect(screen.getByRole('heading', { name: 'Spells' })).toBeInTheDocument()
    const spells = screen.getByRole('textbox', { name: 'Spells' })
    expect(spells.closest('section')).toHaveAccessibleName('Spells')
    await user.click(screen.getByRole('button', { name: 'Notes' }))
    expect(screen.getByRole('heading', { name: 'Features and notes' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Features, spells/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Features and traits').closest('section')).toHaveAccessibleName(
      'Features and notes',
    )
    expect(screen.getByLabelText('Notes and backstory').closest('section')).toBe(
      screen.getByLabelText('Features and traits').closest('section'),
    )
  })

  it('shows from its tab, and not with the stats', async () => {
    const { user } = renderSheet({ readOnly: false })
    expect(await screen.findByRole('heading', { name: 'Vitals' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Spells' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Spells' }))
    expect(screen.getByRole('heading', { name: 'Spells' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Vitals' })).not.toBeInTheDocument()
  })

  it('opens the spell page instead, when one is offered for the display view', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(
      sheet({ sheet: { ...defaultSheetBody(), spells: 'Light, Mage Hand' } }),
    )
    const onOpenSpells = vi.fn()
    const { user } = renderSheet({ readOnly: true, quickHp: true, onOpenSpells })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    expect(onOpenSpells).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('heading', { name: 'Spells' })).not.toBeInTheDocument()
  })

  it('offers no Spells tab in the display view when there are no spells', async () => {
    renderSheet({ readOnly: true, withActions: false })
    await screen.findByRole('heading', { name: 'Vitals' })
    expect(screen.queryByRole('button', { name: 'Spells' })).not.toBeInTheDocument()
  })

  it('shows the spells text read-only, or that nothing is recorded', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(
      sheet({ sheet: { ...defaultSheetBody(), spells: 'Light, Mage Hand' } }),
    )
    const { user } = renderSheet({ readOnly: true, withActions: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    expect(await screen.findByText('Light, Mage Hand')).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Spells' })).not.toBeInTheDocument()
  })
})

describe('Spell slots on the sheet', () => {
  const withSlots = () =>
    sheet({
      sheet: { ...defaultSheetBody(), spells: 'Light', spell_slots: { '1': 3 } },
      spell_slots_used: { '1': 1 },
    })

  it('edits the most slots per level and saves them with the sheet', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withSlots())
    const { sheetActions, user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    const first = screen.getByRole('spinbutton', { name: '1st level' })
    expect(first).toHaveValue(3)
    await user.clear(first)
    await user.type(first, '4')
    await user.type(screen.getByRole('spinbutton', { name: '2nd level' }), '2')
    await user.click(screen.getByRole('button', { name: 'Save sheet' }))
    const body = vi.mocked(sheetActions.saveSheet).mock.calls[0][1]
    expect(body.spell_slots).toEqual({ '1': 4, '2': 2 })
  })

  it('removes a level when its field is cleared', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withSlots())
    const { sheetActions, user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    await user.clear(screen.getByRole('spinbutton', { name: '1st level' }))
    await user.click(screen.getByRole('button', { name: 'Save sheet' }))
    expect(vi.mocked(sheetActions.saveSheet).mock.calls[0][1].spell_slots).toEqual({})
  })

  it('spends and restores slots from the owner’s display view', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withSlots())
    const { sheetActions, user } = renderSheet({ readOnly: true, quickHp: true })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    expect(screen.getByText('2 of 3 left')).toBeVisible()
    await user.click(
      screen.getByRole('button', { name: 'Spend a 1st level slot without naming a spell' }),
    )
    expect(sheetActions.saveSlots).toHaveBeenCalledWith(character().id, { '1': 2 }, {})
    await user.click(screen.getByRole('button', { name: 'Restore a 1st level slot' }))
    expect(sheetActions.saveSlots).toHaveBeenLastCalledWith(character().id, {}, {})
  })

  it('only shows slots on someone else’s sheet', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withSlots())
    const { user } = renderSheet({ readOnly: true, withActions: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    expect(screen.getByText('2 of 3 left')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Spend a/ })).not.toBeInTheDocument()
  })

  it('offers the Spells tab for slots alone', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(
      sheet({ sheet: { ...defaultSheetBody(), spell_slots: { '2': 1 } } }),
    )
    renderSheet({ readOnly: true, withActions: false })
    expect(await screen.findByRole('button', { name: 'Spells' })).toBeInTheDocument()
  })
})

describe('Spell list on the sheet', () => {
  const withList = () =>
    sheet({
      sheet: {
        ...defaultSheetBody(),
        spell_list: [{ ...newSpell('Fireball', 3), damage: '8d6 fire' }, newSpell('Light', 0)],
      },
    })

  it('adds a spell from the quick add and saves it with the sheet', async () => {
    const { sheetActions, user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    await user.type(screen.getByRole('textbox', { name: 'New spell name' }), 'Magic Missile')
    await user.selectOptions(screen.getByLabelText('New spell level'), '1')
    await user.click(screen.getByRole('button', { name: 'Add spell' }))
    expect(screen.getByRole('textbox', { name: 'New spell name' })).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Save sheet' }))
    const list = vi.mocked(sheetActions.saveSheet).mock.calls[0][1].spell_list
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'Magic Missile', level: 1 })
  })

  it('edits a spell’s details and removes a spell', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withList())
    const { sheetActions, user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    await user.click(screen.getByText('Fireball'))
    const range = screen.getAllByLabelText('Range')[0]
    await user.type(range, '150 ft.')
    await user.click(screen.getByRole('button', { name: 'Remove Light' }))
    await user.click(screen.getByRole('button', { name: 'Save sheet' }))
    const list = vi.mocked(sheetActions.saveSheet).mock.calls[0][1].spell_list
    expect(list.map((spell) => [spell.name, spell.range])).toEqual([['Fireball', '150 ft.']])
  })

  it('blocks saving a spell without a name', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withList())
    const { sheetActions, user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    await user.click(screen.getByText('Light'))
    await user.clear(screen.getAllByLabelText('Name')[0])
    await user.click(screen.getByRole('button', { name: 'Save sheet' }))
    expect(sheetActions.saveSheet).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Every spell needs a name.')
  })

  it('shows the list with a roll for the damage in the owner’s display view', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withList())
    const { user } = renderSheet({ readOnly: true, quickHp: true })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    expect(screen.getByRole('region', { name: '3rd level' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Roll Fireball damage, 8d6 fire' })).toBeVisible()
  })

  it('keeps the free-text notes beside the list, and labels them', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(
      sheet({ sheet: { ...withList().sheet, spells: 'Cantrips: Mage Hand' } }),
    )
    const { user } = renderSheet({ readOnly: true, withActions: false })
    await user.click(await screen.findByRole('button', { name: 'Spells' }))
    expect(screen.getByRole('heading', { name: 'Spell notes' })).toBeVisible()
    expect(screen.getByText('Mage Hand')).toBeVisible()
  })

  it('offers the Spells tab for a list alone', async () => {
    vi.mocked(getCharacterSheet).mockResolvedValue(withList())
    renderSheet({ readOnly: true, withActions: false })
    expect(await screen.findByRole('button', { name: 'Spells' })).toBeInTheDocument()
  })
})

describe('Coins and Inventory saving', () => {
  it('saves coins immediately, without touching the save bar', async () => {
    const { sheetActions, user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Coins' }))
    await user.type(screen.getByLabelText(/Gold/), '3')
    await user.click(screen.getByRole('button', { name: 'Add coins' }))
    expect(sheetActions.adjustCurrency).toHaveBeenCalledWith(character().id, {
      cp: 0,
      sp: 0,
      gp: 3,
    })
    expect(screen.getByText('All changes saved')).toBeInTheDocument()
  })

  it('does not lock the sheet fields while a coin or item change saves', async () => {
    renderSheet({
      readOnly: false,
      sheetActions: actions({
        pendingAction: 'currency',
        pendingCharacterId: character().id,
      }),
    })
    expect(await screen.findByLabelText('Maximum HP')).toBeEnabled()
    expect(screen.getByLabelText('Strength score')).toBeEnabled()
  })

  it('still locks the sheet fields while the sheet itself saves', async () => {
    renderSheet({
      readOnly: false,
      sheetActions: actions({ pendingAction: 'sheet', pendingCharacterId: character().id }),
    })
    expect(await screen.findByLabelText('Maximum HP')).toBeDisabled()
  })

  it('keeps a body draft when a coin change updates the sheet', async () => {
    const { user } = renderSheet({ readOnly: false })
    await user.click(await screen.findByRole('button', { name: 'Notes' }))
    await user.type(screen.getByLabelText('Notes and backstory'), 'Kept')
    await user.click(screen.getByRole('button', { name: 'Coins' }))
    await user.type(screen.getByLabelText(/Silver/), '1')
    await user.click(screen.getByRole('button', { name: 'Add coins' }))
    expect(screen.getByLabelText('Notes and backstory')).toHaveValue('Kept')
  })

  it('counts an open item form with input as unsaved, and a clean sheet otherwise', async () => {
    const onDirtyChange = vi.fn()
    const { user } = renderSheet({ readOnly: false, onDirtyChange })
    await user.click(await screen.findByRole('button', { name: 'Inventory' }))
    await user.click(screen.getByRole('button', { name: 'Add item' }))
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
    await user.type(screen.getByLabelText('Name'), 'Lantern')
    expect(onDirtyChange).toHaveBeenLastCalledWith(true)
    // The save bar itself still reads clean: the item form is not part of it.
    expect(screen.getByText('All changes saved')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onDirtyChange).toHaveBeenLastCalledWith(false)
  })

  it('does not ask for items in the dirty state for read-only viewers', async () => {
    const onDirtyChange = vi.fn()
    renderSheet({ readOnly: true, withActions: false, onDirtyChange })
    await screen.findByText('Rope')
    expect(onDirtyChange).not.toHaveBeenCalledWith(true)
  })
})
