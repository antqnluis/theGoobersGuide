import {
  spellSlotLevels,
  type SpellSlotCasts,
  type SpellSlotLevel,
  type SpellSlots,
} from './characterTypes'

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

/** The slots spent and the spells cast into them, saved together. */
export type SlotState = { used: SpellSlots; casts: SpellSlotCasts }

/** The spell names cast at a level, oldest first, never more than the slots spent there. */
export function castNames(max: SpellSlots, slots: SlotState, level: SpellSlotLevel): string[] {
  return (slots.casts[level] ?? []).slice(0, slotsSpent(max, slots.used, level))
}

/**
 * One label per spent slot at a level: the names cast, then "Used" for each slot spent without
 * naming a spell.
 */
export function spentLabels(max: SpellSlots, slots: SlotState, level: SpellSlotLevel) {
  const names = castNames(max, slots, level)
  const unnamed = slotsSpent(max, slots.used, level) - names.length
  return [
    ...names.map((name) => ({ name, named: true })),
    ...Array.from({ length: unnamed }, () => ({ name: 'Used', named: false })),
  ]
}

function withNames(casts: SpellSlotCasts, level: SpellSlotLevel, names: string[]) {
  const next = { ...casts }
  if (names.length === 0) delete next[level]
  else next[level] = names
  return next
}

/**
 * Spends a slot at a level, naming the spell cast into it when given. Unchanged when no slot is
 * left there.
 */
export function castSpell(
  max: SpellSlots,
  slots: SlotState,
  level: SpellSlotLevel,
  name?: string,
): SlotState {
  if (slotsLeft(max, slots.used, level) <= 0) return slots
  const names = castNames(max, slots, level)
  const spell = name?.trim()
  return {
    used: spendSlot(max, slots.used, level),
    casts: withNames(slots.casts, level, spell ? [...names, spell] : names),
  }
}

/**
 * Gets one spent slot back at a level. `at` picks a slot by its place in `spentLabels`; without
 * it the last one goes (a slot spent without a name first, then the newest name). Unchanged
 * when none are spent there.
 */
export function giveBackSlot(
  max: SpellSlots,
  slots: SlotState,
  level: SpellSlotLevel,
  at?: number,
): SlotState {
  const spent = slotsSpent(max, slots.used, level)
  if (spent <= 0) return slots
  const names = castNames(max, slots, level)
  const index = at ?? spent - 1
  const kept = index < names.length ? names.filter((_, place) => place !== index) : names
  return {
    used: restoreSlot(max, slots.used, level),
    casts: withNames(slots.casts, level, kept.slice(0, spent - 1)),
  }
}

/** The slot levels a spell of `spellLevel` can be cast at now: its own level or higher, with a slot left. */
export function castLevelsFor(max: SpellSlots, used: SpellSlots, spellLevel: number) {
  return slotLevels(max).filter(
    (level) => Number(level) >= spellLevel && slotsLeft(max, used, level) > 0,
  )
}
