import { describe, expect, it } from 'vitest'
import { readSpellSlots, validateSheetBody, defaultSheetBody } from './characterValidation'
import {
  anySpent,
  levelName,
  ordinal,
  restoreSlot,
  slotLevels,
  slotsLeft,
  slotsSpent,
  spendSlot,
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
    expect(anySpent({ '2': 1 }, { '2': 3 })).toBe(true)
    expect(anySpent({ '2': 1 }, { '3': 3 })).toBe(false)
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
