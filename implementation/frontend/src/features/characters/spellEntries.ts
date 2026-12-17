import type { SheetRoll } from '../dice/RollButton'
import { attackDamageRoll } from './characterRolls'
import type { CharacterSpell } from './characterTypes'
import { ordinal } from './spellSlots'

/** Level 0 is a cantrip; the rest are "1st level" and up. */
export function spellLevelLabel(level: number) {
  return level === 0 ? 'Cantrips' : `${ordinal(level)} level`
}

export function newSpell(name: string, level: number): CharacterSpell {
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    level,
    casting_time: '',
    range: '',
    components: '',
    duration: '',
    school: '',
    damage: '',
    description: '',
    concentration: false,
    ritual: false,
  }
}

export type SpellGroup = { level: number; spells: CharacterSpell[] }

/** The spells by level, cantrips first, each group in alphabetical order. */
export function groupSpells(spells: readonly CharacterSpell[]): SpellGroup[] {
  const groups = new Map<number, CharacterSpell[]>()
  for (const spell of spells) groups.set(spell.level, [...(groups.get(spell.level) ?? []), spell])
  return [...groups.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([level, list]) => ({
      level,
      spells: list.toSorted((a, b) => a.name.localeCompare(b.name)),
    }))
}

/** The line under a spell's name: school, casting time, range, components, duration, flags. */
export function spellFacts(spell: CharacterSpell) {
  return [
    spell.school,
    spell.casting_time,
    spell.range,
    spell.components,
    spell.duration,
    spell.concentration ? 'Concentration' : '',
    spell.ritual ? 'Ritual' : '',
  ].filter((part) => part.trim() !== '')
}

/** The spell's damage dice as a roll for the dice tray, or null without usable dice. */
export function spellDamageRoll(spell: CharacterSpell, characterId: string): SheetRoll | null {
  return attackDamageRoll(
    { id: spell.id, name: spell.name, bonus: '', damage: spell.damage, notes: '' },
    characterId,
  )
}
