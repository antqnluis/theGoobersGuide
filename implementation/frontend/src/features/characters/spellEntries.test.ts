import { describe, expect, it } from 'vitest'
import { defaultSheetBody, readSpellList, validateSheetBody } from './characterValidation'
import { groupSpells, newSpell, spellDamageRoll, spellFacts, spellLevelLabel } from './spellEntries'

const id = '3f1c9a52-8d4e-4b7a-9c61-0a2b5d7e9f10'

describe('spell entry helpers', () => {
  it('labels levels', () => {
    expect([0, 1, 2, 3, 9].map(spellLevelLabel)).toEqual([
      'Cantrips',
      '1st level',
      '2nd level',
      '3rd level',
      '9th level',
    ])
  })

  it('groups by level, cantrips first, and sorts by name', () => {
    const groups = groupSpells([
      newSpell('Shield', 1),
      newSpell('Fireball', 3),
      newSpell('Light', 0),
      newSpell('Detect Magic', 1),
    ])
    expect(groups.map((group) => group.level)).toEqual([0, 1, 3])
    expect(groups[1].spells.map((spell) => spell.name)).toEqual(['Detect Magic', 'Shield'])
  })

  it('lists the facts that are filled in, with the flags', () => {
    const spell = {
      ...newSpell('Detect Magic', 1),
      school: 'Divination',
      range: 'Self',
      concentration: true,
      ritual: true,
    }
    expect(spellFacts(spell)).toEqual(['Divination', 'Self', 'Concentration', 'Ritual'])
    expect(spellFacts(newSpell('Light', 0))).toEqual([])
  })

  it('rolls the damage dice, and not without any', () => {
    const fireball = { ...newSpell('Fireball', 3), damage: '8d6 fire' }
    const roll = spellDamageRoll(fireball, 'c1')
    expect(roll?.label).toContain('Fireball damage')
    expect(roll?.characterId).toBe('c1')
    expect(spellDamageRoll(newSpell('Light', 0), 'c1')).toBeNull()
    expect(spellDamageRoll({ ...fireball, damage: 'see description' }, 'c1')).toBeNull()
  })
})

describe('reading and validating the spell list', () => {
  it('keeps good entries and repairs or drops the rest', () => {
    const list = readSpellList([
      { id, name: ' Fireball ', level: 3, damage: '8d6 fire', concentration: true },
      { id, name: 'Shield', level: 99 },
      { name: '', level: 1 },
      'nope',
      { name: 'Light', ritual: 'yes' },
    ])
    expect(list.map((spell) => [spell.name, spell.level])).toEqual([
      ['Fireball', 3],
      ['Shield', 0],
      ['Light', 0],
    ])
    expect(list[0].id).toBe(id)
    expect(list[1].id).not.toBe(id)
    expect(list[0].concentration).toBe(true)
    expect(list[2].ritual).toBe(false)
    expect(readSpellList(null)).toEqual([])
  })

  it('refuses what the database would refuse', () => {
    const body = { ...defaultSheetBody(), spell_list: [newSpell('Light', 0)] }
    expect(validateSheetBody(body)).toEqual([])
    expect(
      validateSheetBody({ ...body, spell_list: [{ ...body.spell_list[0], name: '  ' }] }),
    ).toContain('Every spell needs a name.')
    expect(
      validateSheetBody({ ...body, spell_list: [{ ...body.spell_list[0], level: 10 }] }),
    ).toContain('Spell levels must be whole numbers from 0 (cantrip) to 9.')
    expect(
      validateSheetBody({
        ...body,
        spell_list: [{ ...body.spell_list[0], description: 'x'.repeat(801) }],
      }),
    ).toHaveLength(1)
    expect(
      validateSheetBody({
        ...body,
        spell_list: Array.from({ length: 61 }, (_, at) => newSpell(`Spell ${at}`, 1)),
      }),
    ).toContain('Add up to 60 spells.')
  })
})
