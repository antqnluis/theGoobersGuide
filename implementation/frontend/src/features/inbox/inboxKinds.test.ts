import { describe, expect, it } from 'vitest'
import { activityRoute, activitySentence, inboxKinds } from './inboxKinds'
import type { ActivityItem } from './inboxTypes'

const item = (overrides: Partial<ActivityItem> = {}): ActivityItem => ({
  id: 'n1',
  kind: 'member_joined',
  campaign_id: 'c1',
  campaign_name: 'Lantern Vale',
  subject_type: 'campaign_member',
  subject_id: 's1',
  actor_name: 'Mira',
  payload: {},
  group_count: 1,
  created_at: '2026-12-20T10:00:00Z',
  read_at: null,
  ...overrides,
})

describe('inboxKinds', () => {
  it('reads each kind in plain words', () => {
    expect(activitySentence(item())).toBe('Mira joined Lantern Vale')
    expect(activitySentence(item({ kind: 'campaign_invited', campaign_id: null }))).toBe(
      'Mira invited you to Lantern Vale',
    )
    expect(activitySentence(item({ kind: 'long_rest_called' }))).toBe(
      'Mira called a long rest in Lantern Vale',
    )
    expect(activitySentence(item({ kind: 'long_rest_called', group_count: 3 }))).toBe(
      '3 long rests were called in Lantern Vale',
    )
  })

  it('reads the campaign and membership kinds', () => {
    const read = (kind: string, rest: Partial<ActivityItem> = {}) =>
      activitySentence(item({ kind, ...rest }))
    expect(read('campaign_invitation_answered', { payload: { accepted: true } })).toBe(
      'Mira accepted your invitation to Lantern Vale',
    )
    expect(read('campaign_invitation_answered', { payload: { accepted: false } })).toBe(
      'Mira declined your invitation to Lantern Vale',
    )
    expect(read('member_left')).toBe('Mira left Lantern Vale')
    expect(read('member_removed', { actor_name: null })).toBe('You were removed from Lantern Vale')
    expect(read('ownership_transferred', { payload: { new_owner_name: 'Dov' } })).toBe(
      'Mira made Dov the owner of Lantern Vale',
    )
    expect(read('campaign_renamed', { payload: { old_name: 'Old Vale' } })).toBe(
      'Mira renamed Old Vale to Lantern Vale',
    )
    expect(read('next_session_scheduled')).toBe('Mira scheduled the next session of Lantern Vale')
    expect(
      read('next_session_scheduled', { payload: { next_session_at: '2027-01-02T19:00:00Z' } }),
    ).toMatch(/^Mira scheduled the next session of Lantern Vale for .+/)
  })

  it('reads the party and adventure kinds', () => {
    const read = (
      kind: string,
      payload: Record<string, unknown> = {},
      rest: Partial<ActivityItem> = {},
    ) => activitySentence(item({ kind, payload, ...rest }))
    const hero = { character_name: 'Thorn' }
    const quest = { adventure_title: 'The Vault' }
    expect(read('character_joined_party', hero)).toBe('Thorn joined the party in Lantern Vale')
    expect(read('character_status_changed', { ...hero, status: 'deceased' })).toBe(
      'Thorn is now deceased in Lantern Vale',
    )
    expect(read('character_status_changed', { ...hero, status: 'active' })).toBe(
      'Thorn is active again in Lantern Vale',
    )
    expect(read('sheet_shared', hero)).toBe('Mira shared the sheet of Thorn with Lantern Vale')
    expect(read('adventure_created_main', quest)).toBe(
      'Mira started the main adventure “The Vault”',
    )
    expect(read('adventure_invitation_answered', { ...hero, ...quest, accepted: false })).toBe(
      'Thorn declined “The Vault”',
    )
    expect(read('adventure_archived', { ...quest, archived: false })).toBe(
      'Mira restored “The Vault”',
    )
    expect(read('adventure_status_changed', { ...quest, status: 'on_hold' })).toBe(
      'Mira marked “The Vault” on hold',
    )
    expect(read('adventure_details_edited', quest, { group_count: 3 })).toBe(
      '“The Vault” was edited 3 times',
    )
    expect(read('adventure_objective_added', quest, { group_count: 2 })).toBe(
      '2 objectives were added to “The Vault”',
    )
    expect(read('adventure_objective_completed', { ...quest, done: false })).toBe(
      'Mira reopened an objective of “The Vault”',
    )
    expect(read('adventure_update_posted')).toBe('Mira posted an update to an adventure')
    expect(activityRoute(item({ kind: 'adventure_shared' }))).toBe(
      '/app/campaigns/c1?place=adventures',
    )
  })

  it('reads the notes, crafting, and reminder kinds', () => {
    const read = (
      kind: string,
      payload: Record<string, unknown> = {},
      rest: Partial<ActivityItem> = {},
    ) => activitySentence(item({ kind, payload, ...rest }))
    expect(read('note_shared', { title: 'Plans' })).toBe(
      'Mira shared the note “Plans” with Lantern Vale',
    )
    expect(read('note_shared', {}, { group_count: 4 })).toBe(
      'Mira shared 4 notes with Lantern Vale',
    )
    expect(read('note_edited', { title: 'Plans' }, { group_count: 2 })).toBe(
      'The shared note “Plans” was edited 2 times',
    )
    expect(read('npc_shared', { name: 'Berta' })).toBe('Mira shared Berta with Lantern Vale')
    expect(read('npc_edited', { name: 'Berta' })).toBe('Mira edited Berta')
    expect(read('visions_revealed', { visions: 2, fragments: 1 })).toBe(
      'The rest brought 2 new visions and 1 new fragment to your characters in Lantern Vale',
    )
    expect(read('visions_revealed', { visions: 0, fragments: 3 })).toBe(
      'The rest brought 3 new fragments to your characters in Lantern Vale',
    )
    expect(read('crafting_library_changed', { enabled: false })).toBe(
      'Mira turned off a crafting library in Lantern Vale',
    )
    expect(read('next_session_soon')).toBe('The next session of Lantern Vale is coming up')
  })

  it('opens a camp destination for kinds that belong to one, and nothing for lost access', () => {
    expect(activityRoute(item({ kind: 'overview_announcement' }))).toBe(
      '/app/campaigns/c1?place=overview',
    )
    expect(activityRoute(item({ kind: 'member_left' }))).toBe('/app/campaigns/c1?place=party')
    expect(activityRoute(item({ kind: 'member_removed' }))).toBeNull()
    expect(activityRoute(item({ kind: 'campaign_deleted', campaign_id: null }))).toBeNull()
  })

  it('falls back to the snapshot name, then to a neutral word, when the campaign is gone', () => {
    expect(
      activitySentence(item({ campaign_name: null, payload: { campaign_name: 'Old Camp' } })),
    ).toBe('Mira joined Old Camp')
    expect(activitySentence(item({ campaign_name: null, actor_name: null }))).toBe(
      'Someone joined a campaign',
    )
  })

  it('reads a kind this build does not know without failing', () => {
    expect(activitySentence(item({ kind: 'from_the_future' }))).toBe(
      'Something happened in Lantern Vale',
    )
    expect(activityRoute(item({ kind: 'from_the_future' }))).toBeNull()
  })

  it('opens the campaign for campaign events and nothing for a pending invitation', () => {
    expect(activityRoute(item())).toBe('/app/campaigns/c1')
    expect(activityRoute(item({ campaign_id: null }))).toBeNull()
    expect(activityRoute(item({ kind: 'campaign_invited', campaign_id: null }))).toBeNull()
  })

  it('does not treat object prototype names as kinds', () => {
    expect(activitySentence(item({ kind: 'constructor' }))).toBe(
      'Something happened in Lantern Vale',
    )
    expect(Object.keys(inboxKinds)).not.toContain('constructor')
  })
})
