import { spellSlotLevels, type SpellSlotLevel, type SpellSlots } from './characterTypes'

/** 1 → "1st", 2 → "2nd", 3 → "3rd", 4 → "4th". */
export function ordinal(value: number) {
  const hundred = value % 100
  if (hundred >= 11 && hundred <= 13) return `${value}th`
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[value % 10] ?? 'th'
  return `${value}${suffix}`
}

export function levelName(level: SpellSlotLevel) {
  return `${ordinal(Number(level))} level`
}

/** The levels the character has slots at, lowest first. */
export function slotLevels(max: SpellSlots): SpellSlotLevel[] {
  return spellSlotLevels.filter((level) => (max[level] ?? 0) > 0)
}

/** Slots spent at a level, never more than the character has (the maximum may have been lowered). */
export function slotsSpent(max: SpellSlots, used: SpellSlots, level: SpellSlotLevel) {
  return Math.min(used[level] ?? 0, max[level] ?? 0)
}

export function slotsLeft(max: SpellSlots, used: SpellSlots, level: SpellSlotLevel) {
  return (max[level] ?? 0) - slotsSpent(max, used, level)
}

/** The spent slots after casting at a level; unchanged when none are left there. */
export function spendSlot(max: SpellSlots, used: SpellSlots, level: SpellSlotLevel): SpellSlots {
  if (slotsLeft(max, used, level) <= 0) return used
  return { ...used, [level]: slotsSpent(max, used, level) + 1 }
}

/** The spent slots after getting one back at a level; unchanged when none are spent there. */
export function restoreSlot(max: SpellSlots, used: SpellSlots, level: SpellSlotLevel): SpellSlots {
  const spent = slotsSpent(max, used, level)
  if (spent <= 0) return used
  const next = { ...used }
  if (spent === 1) delete next[level]
  else next[level] = spent - 1
  return next
}

export function anySpent(max: SpellSlots, used: SpellSlots) {
  return slotLevels(max).some((level) => slotsSpent(max, used, level) > 0)
}
