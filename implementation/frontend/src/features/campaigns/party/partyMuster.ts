// The Bedroll circle's read of the party: how each adventurer is holding up, what the party has
// left between them, and who should keep which watch tonight. Pure, so the rules can be tested
// without a sheet query. Every number comes from sheets row-level security already let this
// member read; a private sheet arrives as null and counts as unknown, never as zero.

import { initiativeBonus, passivePerception } from '../../characters/characterSheetRules'
import type { CharacterSheet, CharacterSummary } from '../../characters/characterTypes'
import { slotLevels, slotsLeft } from '../../characters/spellSlots'

export type Condition = 'unknown' | 'hale' | 'wounded' | 'bloodied' | 'down'

export const conditionLabels: Record<Condition, string> = {
  unknown: 'HP not set',
  hale: 'Hale',
  wounded: 'Wounded',
  bloodied: 'Bloodied',
  down: 'Down',
}

export type HitPoints = {
  current: number | null
  max: number | null
  temp: number
  /** Current over maximum, clamped to 0–1; null when either is unset. */
  ratio: number | null
  condition: Condition
}

/** Bloodied at half or below, as the table calls it; down at 0. */
export function hitPoints(
  sheet: Pick<CharacterSheet, 'current_hp' | 'max_hp' | 'temp_hp'>,
): HitPoints {
  const current = sheet.current_hp
  const max = sheet.max_hp
  const temp = Math.max(0, sheet.temp_hp ?? 0)
  if (current !== null && current <= 0) {
    return { current, max, temp, ratio: max ? 0 : null, condition: 'down' }
  }
  if (current === null || max === null || max <= 0) {
    return { current, max, temp, ratio: null, condition: 'unknown' }
  }
  const ratio = Math.min(1, current / max)
  const condition: Condition = ratio <= 0.5 ? 'bloodied' : current < max ? 'wounded' : 'hale'
  return { current, max, temp, ratio, condition }
}

export type SlotTally = { left: number; max: number }

/** Every spell slot the sheet has, and how many are unspent; null for a sheet with none. */
export function slotTally(sheet: Pick<CharacterSheet, 'sheet' | 'spell_slots_used'>) {
  const max = sheet.sheet.spell_slots
  const levels = slotLevels(max)
  if (levels.length === 0) return null
  return levels.reduce<SlotTally>(
    (tally, level) => ({
      left: tally.left + slotsLeft(max, sheet.spell_slots_used, level),
      max: tally.max + (max[level] ?? 0),
    }),
    { left: 0, max: 0 },
  )
}

/** A whole gold-piece value of the purse, to two places. */
export function purseInGold(sheet: Pick<CharacterSheet, 'cp' | 'sp' | 'gp'>) {
  return Math.round(sheet.gp * 100 + sheet.sp * 10 + sheet.cp) / 100
}

/** A party character, with its sheet when this member may read it (null when not). */
export type MusterEntry = {
  character: Pick<CharacterSummary, 'id' | 'name' | 'level'>
  sheet: CharacterSheet | null
}

/** Whoever leads the party at something; ties share the honour. */
export type Standout = { names: string[]; value: number }

export type Verdict = 'unknown' | 'down' | 'long-rest' | 'short-rest' | 'ready'

export const verdictCopy: Record<Verdict, string> = {
  unknown: 'No one has shared their hit points yet, so the fire can’t tell how the party fares.',
  down: 'Someone is down. Tend to them before anything else.',
  'long-rest': 'Worn thin. Bank the fire and take a long rest.',
  'short-rest': 'Bruised but standing. A short rest would do them good.',
  ready: 'Rested and ready for whatever the road brings.',
}

export type Muster = {
  size: number
  /** Party characters whose sheet this member can read. */
  readable: number
  averageLevel: number
  /** Summed over sheets with both values set; null when none has. */
  hitPoints: { current: number; max: number } | null
  keenest: Standout | null
  quickest: Standout | null
  sturdiest: Standout | null
  slots: SlotTally | null
  bloodied: number
  down: number
  /** Total coin in gold pieces across readable sheets. */
  coin: number
  verdict: Verdict
}

type ReadableEntry = MusterEntry & { sheet: CharacterSheet }

function standout(
  entries: readonly ReadableEntry[],
  value: (entry: ReadableEntry) => number | null,
) {
  let best: Standout | null = null
  for (const entry of entries) {
    const score = value(entry)
    if (score === null) continue
    if (!best || score > best.value) best = { names: [entry.character.name], value: score }
    else if (score === best.value) best.names.push(entry.character.name)
  }
  return best
}

/** The party's state at a glance. `entries` is the active, in-party characters only. */
export function muster(entries: readonly MusterEntry[]): Muster {
  const readable = entries.flatMap((entry): ReadableEntry[] =>
    entry.sheet ? [{ ...entry, sheet: entry.sheet }] : [],
  )
  const vitals = readable.map((entry) => hitPoints(entry.sheet))
  const known = vitals.filter(
    (hp): hp is HitPoints & { current: number; max: number } =>
      hp.current !== null && hp.max !== null && hp.max > 0,
  )
  const hpTotal = known.length
    ? known.reduce(
        (total, hp) => ({
          current: total.current + Math.max(0, hp.current),
          max: total.max + hp.max,
        }),
        { current: 0, max: 0 },
      )
    : null

  const tallies = readable.flatMap((entry) => slotTally(entry.sheet) ?? [])
  const slots: SlotTally | null = tallies.length
    ? tallies.reduce((total, tally) => ({
        left: total.left + tally.left,
        max: total.max + tally.max,
      }))
    : null

  const down = vitals.filter((hp) => hp.condition === 'down').length
  const bloodied = vitals.filter((hp) => hp.condition === 'bloodied').length

  const hpRatio = hpTotal ? hpTotal.current / hpTotal.max : null
  const slotRatio = slots ? slots.left / slots.max : null
  let verdict: Verdict
  if (down > 0) verdict = 'down'
  else if (hpRatio === null) verdict = 'unknown'
  else if (hpRatio < 0.5 || (slotRatio !== null && slotRatio < 0.34) || bloodied * 2 > known.length)
    verdict = 'long-rest'
  else if (hpRatio < 0.9 || bloodied > 0 || (slotRatio !== null && slotRatio < 1))
    verdict = 'short-rest'
  else verdict = 'ready'

  const levels = entries.map((entry) => entry.character.level)
  return {
    size: entries.length,
    readable: readable.length,
    averageLevel: levels.length
      ? Math.round((levels.reduce((a, b) => a + b, 0) / levels.length) * 10) / 10
      : 0,
    hitPoints: hpTotal,
    keenest: standout(readable, (entry) =>
      passivePerception(entry.sheet.sheet, entry.character.level),
    ),
    quickest: standout(readable, (entry) => initiativeBonus(entry.sheet.sheet)),
    sturdiest: standout(readable, (entry) => entry.sheet.armor_class),
    slots,
    bloodied,
    down,
    coin:
      Math.round(readable.reduce((total, entry) => total + purseInGold(entry.sheet) * 100, 0)) /
      100,
    verdict,
  }
}

export type WatchKeeper = { id: string; name: string; perception: number | null }
export type Watch = { name: string; keepers: WatchKeeper[] }

const watchNames: Record<number, readonly string[]> = {
  1: ['All night'],
  2: ['First watch', 'Last watch'],
  3: ['First watch', 'Middle watch', 'Last watch'],
}

export type WatchRota = {
  watches: Watch[]
  /** Characters at 0 hit points: they rest tonight and stand no watch. */
  resting: WatchKeeper[]
}

const byPerception = (a: WatchKeeper, b: WatchKeeper) => {
  // Unknown perception sorts last; equal (or both unknown) falls back to the name.
  if (a.perception !== b.perception) {
    if (a.perception === null) return 1
    if (b.perception === null) return -1
    return b.perception - a.perception
  }
  return a.name.localeCompare(b.name)
}

/**
 * A suggested rota for the night: up to three watches, the sharpest eyes dealt out first and
 * back again ("snake" order), so no watch is left with only the dullest. Characters whose
 * sheet is private still stand a watch; their perception is unknown, so they are dealt last.
 * Anyone down at 0 hit points rests instead.
 */
export function watchRota(entries: readonly MusterEntry[]): WatchRota {
  const keepers: WatchKeeper[] = []
  const resting: WatchKeeper[] = []
  for (const entry of entries) {
    const keeper = {
      id: entry.character.id,
      name: entry.character.name,
      perception: entry.sheet ? passivePerception(entry.sheet.sheet, entry.character.level) : null,
    }
    const down = entry.sheet !== null && hitPoints(entry.sheet).condition === 'down'
    ;(down ? resting : keepers).push(keeper)
  }
  keepers.sort(byPerception)
  resting.sort((a, b) => a.name.localeCompare(b.name))
  if (keepers.length === 0) return { watches: [], resting }

  const count = Math.min(3, keepers.length)
  const watches: Watch[] = watchNames[count].map((name) => ({ name, keepers: [] }))
  keepers.forEach((keeper, index) => {
    const round = Math.floor(index / count)
    const position = index % count
    const watch = round % 2 === 0 ? position : count - 1 - position
    watches[watch].keepers.push(keeper)
  })
  return { watches, resting }
}

/** The sharpest eyes on a watch, or null when no keeper's perception is known. */
export function watchPerception(watch: Watch) {
  const known = watch.keepers.flatMap((keeper) =>
    keeper.perception === null ? [] : [keeper.perception],
  )
  return known.length ? Math.max(...known) : null
}
