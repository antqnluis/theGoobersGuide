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
    expect(Object.keys(inboxKinds)).toEqual([
      'campaign_invited',
      'member_joined',
      'long_rest_called',
    ])
  })
})
