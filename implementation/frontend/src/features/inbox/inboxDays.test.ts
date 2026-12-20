import { describe, expect, it } from 'vitest'
import { dayLabel, groupByDay } from './inboxDays'
import type { ActivityItem } from './inboxTypes'

const now = new Date(2026, 11, 20, 15, 0)
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour).toISOString()
const row = (id: string, created_at: string) => ({ id, created_at }) as ActivityItem

describe('inboxDays', () => {
  it('labels today, yesterday, and older days', () => {
    expect(dayLabel(at(20, 1), now)).toBe('Today')
    expect(dayLabel(at(19, 23), now)).toBe('Yesterday')
    expect(dayLabel(at(10), now)).toMatch(/Dec/)
    expect(dayLabel(new Date(2025, 5, 1).toISOString(), now)).toMatch(/2025/)
  })

  it('groups consecutive rows of the same day, keeping the order', () => {
    const groups = groupByDay([row('a', at(20, 12)), row('b', at(20, 8)), row('c', at(19))], now)
    expect(groups.map((group) => [group.label, group.items.map((i) => i.id)])).toEqual([
      ['Today', ['a', 'b']],
      ['Yesterday', ['c']],
    ])
  })
})
