import { describe, expect, it } from 'vitest'
import { character } from '../../characters/characterTestData'
import type { RosterMember } from './campLayout'
import { partyCharacterOf } from './campSheets'

const member = (index: number, role = 'member') =>
  ({
    profile_id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    role,
    username: `player_${index}`,
  }) satisfies RosterMember

const owner = member(1, 'owner')
const guest = member(2)

const shared = (profile: RosterMember, id: string, overrides = {}) =>
  character({
    id,
    owner_id: profile.profile_id,
    name: `Hero ${id}`,
    sheet_visibility: 'campaign',
    ...overrides,
  })

describe('partyCharacterOf', () => {
  it('finds the active, in-party character of a member, and no one else', () => {
    const mine = shared(guest, 'a')
    expect(partyCharacterOf([mine], guest.profile_id)).toBe(mine)
    expect(partyCharacterOf([mine], owner.profile_id)).toBeUndefined()
    expect(partyCharacterOf([{ ...mine, in_party: false }], guest.profile_id)).toBeUndefined()
    expect(partyCharacterOf([{ ...mine, status: 'retired' }], guest.profile_id)).toBeUndefined()
  })
})
