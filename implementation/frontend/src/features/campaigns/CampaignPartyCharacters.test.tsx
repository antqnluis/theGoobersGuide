import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCharacterSheet } from '../characters/characterService'
import { character, sheet, userId } from '../characters/characterTestData'
import type { CharacterSummary } from '../characters/characterTypes'
import { CampaignPartyMembers } from './CampaignPartyMembers'
import type { CampaignRosterMember } from './campaignTypes'

vi.mock('../characters/characterService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../characters/characterService')>()),
  getCharacterSheet: vi.fn(),
}))

afterEach(cleanup)
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getCharacterSheet).mockResolvedValue(sheet())
})

const ally = '00000000-0000-4000-8000-000000000002'
const warden = '00000000-0000-4000-8000-000000000003'
const roster: CampaignRosterMember[] = [
  { profile_id: warden, role: 'owner', username: 'game_master' },
  { profile_id: userId, role: 'member', username: 'me_myself' },
  { profile_id: ally, role: 'member', username: 'player_two' },
]

function Harness({
  characters,
  status = 'success',
}: {
  characters: CharacterSummary[]
  status?: 'pending' | 'error' | 'success'
}) {
  const [sheetId, setSheetId] = useState<string | null>(null)
  return (
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CampaignPartyMembers
        campaignName="The Red Hand"
        characters={characters}
        charactersStatus={status}
        confirmation={null}
        error={null}
        isOwner={false}
        onConfirmationChange={vi.fn()}
        onLeaveCampaign={vi.fn()}
        onRemoveMember={vi.fn()}
        onRetry={vi.fn()}
        onSheetChange={setSheetId}
        pendingAction={null}
        pendingProfileId={null}
        roster={roster}
        sheetCharacterId={sheetId}
        status="success"
        userId={userId}
      />
    </QueryClientProvider>
  )
}

const sorrel = character({
  id: 'sorrel',
  owner_id: ally,
  name: 'Sorrel',
  species: 'Gnome',
  class_name: 'Wizard',
  level: 5,
  sheet_visibility: 'campaign',
})
const brand = character({ id: 'brand', owner_id: userId, name: 'Brand' })
const dray = character({ id: 'dray', owner_id: warden, name: 'Dray', sheet_visibility: 'private' })

describe('Party panel characters', () => {
  it('lists each in-party character and counts the members who have one', () => {
    render(<Harness characters={[sorrel, brand]} />)
    expect(screen.getByText('2 of 3 members have a character in the party.')).toBeVisible()
    // The row is named for the character, so the party line only describes it.
    const list = screen.getByRole('list', { name: 'Campaign members' })
    expect(screen.getByText('Level 5 Gnome Wizard')).toBeVisible()
    expect(within(list).queryByText('Sorrel')).toBeNull()
    expect(screen.getByText('No character in the party')).toBeVisible()
  })

  it('ignores retired, deceased, and out-of-party characters', () => {
    render(
      <Harness
        characters={[
          { ...sorrel, status: 'retired', in_party: false },
          { ...brand, in_party: false },
          { ...dray, status: 'deceased', in_party: false },
        ]}
      />,
    )
    expect(screen.getByText('0 of 3 members have a character in the party.')).toBeVisible()
    expect(screen.getAllByText('No character in the party')).toHaveLength(3)
    expect(screen.queryByText('Sorrel')).toBeNull()
  })

  it('shows no character lines or count until characters have loaded', () => {
    const pending = render(<Harness characters={[]} status="pending" />)
    expect(screen.queryByText(/character in the party/)).toBeNull()
    pending.unmount()
    render(<Harness characters={[]} status="error" />)
    expect(screen.queryByText(/character in the party/)).toBeNull()
    expect(screen.getByText('game_master')).toBeVisible()
  })

  it('offers View sheet for shared and own sheets only', () => {
    render(<Harness characters={[sorrel, brand, dray]} />)
    expect(screen.getByRole('button', { name: "View Sorrel's sheet" })).toBeVisible()
    expect(screen.getByRole('button', { name: "View Brand's sheet" })).toBeVisible()
    expect(screen.queryByRole('button', { name: /View Dray/ })).toBeNull()
  })

  it('opens a shared sheet read-only, then returns focus to its button', async () => {
    const user = userEvent.setup()
    render(<Harness characters={[sorrel]} />)
    const trigger = screen.getByRole('button', { name: "View Sorrel's sheet" })
    await user.click(trigger)

    expect(await screen.findByRole('heading', { name: 'Sorrel' })).toHaveFocus()
    expect(screen.getByRole('heading', { name: 'Vitals' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Edit character|Save/ })).toBeNull()
    expect(screen.getByRole('heading', { name: 'People in this campaign' })).toBeInTheDocument()
    expect(getCharacterSheet).toHaveBeenCalledWith('sorrel')

    await user.click(screen.getByRole('button', { name: 'Back to party' }))
    expect(screen.getByRole('button', { name: "View Sorrel's sheet" })).toHaveFocus()
  })

  it('says the sheet is gone when the character is no longer visible', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Harness characters={[sorrel]} />)
    await user.click(screen.getByRole('button', { name: "View Sorrel's sheet" }))
    expect(await screen.findByRole('heading', { name: 'Vitals' })).toBeVisible()
    rerender(<Harness characters={[]} />)
    expect(screen.getByText('This sheet is no longer available.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Back to party' })).toBeVisible()
  })

  it('says the sheet is gone when its owner stops sharing it', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<Harness characters={[sorrel]} />)
    await user.click(screen.getByRole('button', { name: "View Sorrel's sheet" }))
    expect(await screen.findByRole('heading', { name: 'Vitals' })).toBeVisible()
    rerender(<Harness characters={[{ ...sorrel, sheet_visibility: 'private' }]} />)
    expect(screen.getByText('This sheet is no longer available.')).toBeVisible()
  })
})

describe('Bedroll circle vitals', () => {
  beforeEach(() => {
    vi.mocked(getCharacterSheet).mockImplementation(async (id) => {
      if (id === 'sorrel') return sheet({ character_id: 'sorrel', current_hp: 10, max_hp: 30 })
      if (id === 'brand') {
        return sheet({ character_id: 'brand', current_hp: 30, max_hp: 30, temp_hp: 5, gp: 12 })
      }
      return null
    })
  })

  it('shows each readable sheet’s hit points and condition, and what the fire makes of them', async () => {
    render(<Harness characters={[sorrel, brand]} />)
    expect(screen.getByRole('heading', { name: 'Around the fire' })).toBeVisible()
    expect(await screen.findByText('Bloodied')).toBeVisible()
    expect(screen.getByText('Hale')).toBeVisible()
    expect(screen.getByText('+5 temp')).toBeVisible()
    expect(
      await screen.findByText('Bruised but standing. A short rest would do them good.'),
    ).toBeVisible()
    const muster = screen.getByRole('region', { name: 'Around the fire' })
    // Read as "40 of 60"; the slash is only for the eye.
    expect(muster).toHaveTextContent('Hit points40 / of 60')
    expect(screen.getByText('12 gp')).toBeVisible()
  })

  it('never asks for a private sheet, and says it is left out', async () => {
    render(<Harness characters={[sorrel, dray]} />)
    expect(screen.getByText('Sheet kept private, so their vitals stay with them.')).toBeVisible()
    expect(
      await screen.findByText('1 sheet is private and left out of these numbers.'),
    ).toBeVisible()
    expect(getCharacterSheet).not.toHaveBeenCalledWith('dray')
  })

  it('rolls initiative only from the player’s own bedroll', async () => {
    render(<Harness characters={[sorrel, brand]} />)
    expect(await screen.findByRole('button', { name: /Roll initiative for Brand/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: /Roll initiative for Sorrel/ })).toBeNull()
  })

  it('suggests a night watch with everyone in the party', async () => {
    render(<Harness characters={[sorrel, brand, dray]} />)
    await screen.findByText('Bloodied')
    const watch = screen.getByRole('region', { name: 'Night watch' })
    expect(within(watch).getByText('First watch')).toBeVisible()
    expect(within(watch).getByText('Middle watch')).toBeVisible()
    expect(within(watch).getByText('Last watch')).toBeVisible()
    // Dray's sheet is private, so their perception is unknown and they take the last watch.
    expect(within(watch).getAllByRole('listitem')[2]).toHaveTextContent('Dray')
  })

  it('shows no board when no one has a character in the party', () => {
    render(<Harness characters={[{ ...sorrel, in_party: false }]} />)
    expect(screen.queryByRole('heading', { name: 'Around the fire' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Night watch' })).toBeNull()
  })

  it('reports a sheet that fails to load, apart from private ones, and retries it', async () => {
    const user = userEvent.setup()
    let fail = true
    vi.mocked(getCharacterSheet).mockImplementation(async (id) => {
      if (id === 'sorrel' && fail) throw new Error('network down')
      return sheet({ character_id: id, current_hp: 30, max_hp: 30 })
    })
    render(<Harness characters={[sorrel, brand, dray]} />)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('One sheet couldn’t be read, so it is left out for now.')
    expect(screen.getByText('1 sheet is private and left out of these numbers.')).toBeVisible()

    fail = false
    await user.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findAllByText('Hale')).toHaveLength(2)
    expect(screen.queryByText(/couldn’t be read/)).toBeNull()
  })

  it('lets a downed character rest instead of standing a watch', async () => {
    vi.mocked(getCharacterSheet).mockImplementation(async (id) =>
      sheet({ character_id: id, current_hp: id === 'sorrel' ? 0 : 20, max_hp: 30 }),
    )
    render(<Harness characters={[sorrel, brand]} />)
    const watch = screen.getByRole('region', { name: 'Night watch' })
    expect(await within(watch).findByText('Sorrel is down and rests tonight.')).toBeVisible()
    expect(within(watch).getByText('All night')).toBeVisible()
    expect(within(watch).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByText('Someone is down. Tend to them before anything else.')).toBeVisible()
  })

  it('suggests no watch when everyone is down', async () => {
    vi.mocked(getCharacterSheet).mockImplementation(async (id) =>
      sheet({ character_id: id, current_hp: 0, max_hp: 30 }),
    )
    render(<Harness characters={[sorrel]} />)
    expect(
      await screen.findByText('No one is fit to stand watch tonight. Keep the fire high.'),
    ).toBeVisible()
  })
})
