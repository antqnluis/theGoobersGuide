import { describe, expect, it } from 'vitest'
import { campaignInbox, elsewhereInbox, totalInbox } from './inboxQueries'

const counts = [
  { campaign_id: null, needs_you: 1, unread: 0 },
  { campaign_id: 'a', needs_you: 2, unread: 3 },
  { campaign_id: 'b', needs_you: 0, unread: 4 },
]

describe('inbox counts', () => {
  it('adds requests and unread activity', () => {
    expect(totalInbox(counts)).toBe(10)
    expect(totalInbox(undefined)).toBe(0)
    expect(campaignInbox(counts, 'a')).toBe(5)
    expect(campaignInbox(counts, 'missing')).toBe(0)
  })

  it('counts everything outside one campaign, including requests that belong to none', () => {
    expect(elsewhereInbox(counts, 'a')).toBe(5)
    expect(elsewhereInbox(counts, 'b')).toBe(6)
    expect(elsewhereInbox(counts, 'missing')).toBe(10)
    expect(elsewhereInbox(undefined, 'a')).toBe(0)
  })
})
