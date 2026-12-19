import { describe, expect, it } from 'vitest'
import {
  readSpellSlotCasts,
  readSpellSlots,
  validateSheetBody,
  defaultSheetBody,
} from './characterValidation'
import {
  castLevelsFor,
  castNames,
  castSpell,
  giveBackSlot,
  levelName,
  ordinal,
  restoreSlot,
  slotLevels,
  slotsLeft,
  slotsSpent,
  spendSlot,
  spentLabels,
} from './spellSlots'

describe('spell slot helpers', () => {
  it('names levels', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
    ])
    expect(levelName('3')).toBe('3rd level')
  })

  it('lists only the levels that have slots, lowest first', () => {
    expect(slotLevels({ '3': 2, '1': 4, '2': 0 })).toEqual(['1', '3'])
  })

  it('spends and restores one slot at a time, never past the limits', () => {
    const max = { '1': 2 }
    const once = spendSlot(max, {}, '1')
    expect(once).toEqual({ '1': 1 })
    const twice = spendSlot(max, once, '1')
    expect(twice).toEqual({ '1': 2 })
    expect(slotsLeft(max, twice, '1')).toBe(0)
    expect(spendSlot(max, twice, '1')).toBe(twice)
    expect(restoreSlot(max, twice, '1')).toEqual({ '1': 1 })
    expect(restoreSlot(max, once, '1')).toEqual({})
    expect(restoreSlot(max, {}, '1')).toEqual({})
  })

  it('counts spent slots down when the maximum is lowered', () => {
    expect(slotsSpent({ '2': 1 }, { '2': 3 }, '2')).toBe(1)
    expect(slotsLeft({ '2': 1 }, { '2': 3 }, '2')).toBe(0)
  })
})

describe('reading and validating spell slots', () => {
  it('keeps whole counts at levels 1 to 9 and drops the rest', () => {
    expect(
      readSpellSlots({ '1': 4, '2': 0, '3': 1.5, '4': '2', '10': 2, '9': 100, '5': 99 }),
    ).toEqual({ '1': 4, '5': 99 })
    expect(readSpellSlots(null)).toEqual({})
    expect(readSpellSlots([1, 2])).toEqual({})
  })

  it('refuses counts the database would refuse', () => {
    const body = { ...defaultSheetBody(), spell_slots: { '1': 100 } }
    expect(validateSheetBody(body)).toContain('Spell slots must be whole numbers between 0 and 99.')
    expect(validateSheetBody({ ...body, spell_slots: { '1': 4 } })).toEqual([])
  })
})

describe('spells cast into slots', () => {
  const max = { '1': 3, '3': 2 } as const
  const none = { used: {}, casts: {} }

  it('names the spell cast, or leaves the slot unnamed', () => {
    let slots = castSpell(max, none, '1', 'Shield')
    expect(slots).toEqual({ used: { '1': 1 }, casts: { '1': ['Shield'] } })
    slots = castSpell(max, slots, '1')
    expect(slots).toEqual({ used: { '1': 2 }, casts: { '1': ['Shield'] } })
    expect(spentLabels(max, slots, '1')).toEqual([
      { name: 'Shield', named: true },
      { name: 'Used', named: false },
    ])
  })

  it('leaves the slots alone when none are left', () => {
    const full = { used: { '3': 2 }, casts: { '3': ['Fireball', 'Fly'] } }
    expect(castSpell(max, full, '3', 'Haste')).toBe(full)
  })

  it('gives back the last slot, unnamed ones first, or a chosen one', () => {
    const slots = { used: { '1': 3 }, casts: { '1': ['Shield', 'Sleep'] } }
    expect(giveBackSlot(max, slots, '1')).toEqual({
      used: { '1': 2 },
      casts: { '1': ['Shield', 'Sleep'] },
    })
    expect(giveBackSlot(max, slots, '1', 0)).toEqual({
      used: { '1': 2 },
      casts: { '1': ['Sleep'] },
    })
    const named = { used: { '1': 1 }, casts: { '1': ['Shield'] } }
    expect(giveBackSlot(max, named, '1')).toEqual({ used: {}, casts: {} })
    expect(giveBackSlot(max, none, '1')).toBe(none)
  })

  it('never shows more names than slots spent', () => {
    // The maximum was lowered under the names on record.
    const slots = { used: { '1': 3 }, casts: { '1': ['A', 'B', 'C'] } }
    expect(castNames({ '1': 1 }, slots, '1')).toEqual(['A'])
  })

  it('finds the levels a spell can be cast at, upcasting included', () => {
    expect(castLevelsFor(max, {}, 1)).toEqual(['1', '3'])
    expect(castLevelsFor(max, { '3': 2 }, 2)).toEqual([])
    expect(castLevelsFor(max, { '1': 3 }, 1)).toEqual(['3'])
  })

  it('reads stored names, dropping bad ones', () => {
    expect(readSpellSlotCasts({ '1': ['Shield', '', 4], '0': ['Light'], '2': 'Web' })).toEqual({
      '1': ['Shield'],
    })
    expect(readSpellSlotCasts(null)).toEqual({})
  })
})
