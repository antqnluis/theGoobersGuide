import { describe, expect, it } from 'vitest'
import { describeLibrary, describeRest, formatRestTime, formatShortDate } from './craftingText'

describe('describeRest', () => {
  it('names how many characters visions come to', () => {
    expect(describeRest({ character_count: 4, library_count: 1 })).toBe(
      'The party rests. Visions come to 4 characters.',
    )
    expect(describeRest({ character_count: 1, library_count: 2 })).toBe(
      'The party rests. Visions come to 1 character.',
    )
  })

  it('says so when no library is on, or no character is active', () => {
    expect(describeRest({ character_count: 4, library_count: 0 })).toBe(
      'The party rests, but no library is turned on, so nothing stirs.',
    )
    expect(describeRest({ character_count: 0, library_count: 1 })).toBe(
      'The party rests. No active characters to receive visions.',
    )
  })
})

describe('formatRestTime', () => {
  it('writes a short date and time', () => {
    expect(formatRestTime('2026-11-27T21:04:00Z')).toMatch(/^Nov 2[78], 2026, \d{1,2}:04 [AP]M$/)
  })
})

describe('describeLibrary', () => {
  const now = new Date('2026-12-18T12:00:00')

  it('says what an empty library needs', () => {
    expect(describeLibrary({ item_count: 0, recipe_count: 0, last_import_at: null }, now)).toBe(
      'Empty. Import a pack to fill it.',
    )
  })

  it('counts items and recipes and dates the last import', () => {
    expect(
      describeLibrary(
        { item_count: 1200, recipe_count: 1, last_import_at: '2026-12-03T12:00:00' },
        now,
      ),
    ).toBe('1,200 items · 1 recipe · last import Dec 3')
    expect(describeLibrary({ item_count: 6, recipe_count: 3, last_import_at: null }, now)).toBe(
      '6 items · 3 recipes',
    )
  })

  it('adds the year only for an earlier year', () => {
    expect(formatShortDate('2025-11-27T12:00:00', now)).toBe('Nov 27, 2025')
    expect(formatShortDate('2026-11-27T12:00:00', now)).toBe('Nov 27')
  })
})
