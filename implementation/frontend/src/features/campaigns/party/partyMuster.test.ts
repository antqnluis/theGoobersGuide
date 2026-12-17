import { describe, expect, it } from 'vitest'
import { defaultSheetBody } from '../../characters/characterValidation'
import { sheet } from '../../characters/characterTestData'
import type { CharacterSheet } from '../../characters/characterTypes'
import {
  hitPoints,
  muster,
  purseInGold,
  slotTally,
  watchPerception,
  watchRota,
  type MusterEntry,
} from './partyMuster'

/** A sheet whose Wisdom (and so passive Perception) is set from a target score. */
function withPerception(perception: number, overrides: Partial<CharacterSheet> = {}) {
  const body = defaultSheetBody()
  // Level 1, unproficient: passive Perception is 10 + the Wisdom modifier.
  body.abilities.wis = 10 + (perception - 10) * 2
  return sheet({ ...overrides, sheet: body })
}

function entry(name: string, characterSheet: CharacterSheet | null, level = 1): MusterEntry {
  return { character: { id: name.toLowerCase(), name, level }, sheet: characterSheet }
}

describe('hitPoints', () => {
  it('names the condition from current over maximum', () => {
    expect(hitPoints({ current_hp: 30, max_hp: 30, temp_hp: 0 }).condition).toBe('hale')
    expect(hitPoints({ current_hp: 16, max_hp: 30, temp_hp: 0 }).condition).toBe('wounded')
    expect(hitPoints({ current_hp: 15, max_hp: 30, temp_hp: 0 }).condition).toBe('bloodied')
    expect(hitPoints({ current_hp: 0, max_hp: 30, temp_hp: 0 }).condition).toBe('down')
  })

  it('treats unset values as unknown, but zero hit points as down even without a maximum', () => {
    expect(hitPoints({ current_hp: null, max_hp: 30, temp_hp: 0 })).toMatchObject({
      condition: 'unknown',
      ratio: null,
    })
    expect(hitPoints({ current_hp: 5, max_hp: null, temp_hp: 0 }).condition).toBe('unknown')
    expect(hitPoints({ current_hp: 0, max_hp: null, temp_hp: 0 }).condition).toBe('down')
  })

  it('clamps the ratio and never reports negative temporary hit points', () => {
    expect(hitPoints({ current_hp: 40, max_hp: 30, temp_hp: -3 })).toMatchObject({
      ratio: 1,
      temp: 0,
      condition: 'hale',
    })
  })
})

describe('slotTally and purseInGold', () => {
  it('sums unspent slots over every level, and is null for a sheet without any', () => {
    const body = { ...defaultSheetBody(), spell_slots: { '1': 4, '2': 2 } }
    expect(slotTally(sheet({ sheet: body, spell_slots_used: { '1': 3 } }))).toEqual({
      left: 3,
      max: 6,
    })
    expect(slotTally(sheet())).toBeNull()
  })

  it('values a purse in gold pieces', () => {
    expect(purseInGold({ gp: 12, sp: 5, cp: 7 })).toBe(12.57)
  })
})

describe('muster', () => {
  it('sums known hit points and names who leads at what, sharing ties', () => {
    const result = muster([
      entry('Sorrel', withPerception(14, { current_hp: 10, max_hp: 20, armor_class: 12 }), 5),
      entry('Brand', withPerception(14, { current_hp: 30, max_hp: 30, armor_class: 18 }), 4),
      entry('Dray', null, 6),
    ])
    expect(result).toMatchObject({
      size: 3,
      readable: 2,
      averageLevel: 5,
      hitPoints: { current: 40, max: 50 },
      sturdiest: { names: ['Brand'], value: 18 },
      bloodied: 1,
      down: 0,
    })
    expect(result.keenest?.names).toEqual(['Sorrel', 'Brand'])
  })

  it('never counts a private sheet as zero', () => {
    const result = muster([entry('Dray', null)])
    expect(result.hitPoints).toBeNull()
    expect(result.keenest).toBeNull()
    expect(result.coin).toBe(0)
    expect(result.verdict).toBe('unknown')
  })

  it('reads the fire: down, long rest, short rest, ready', () => {
    const fresh = { current_hp: 30, max_hp: 30 }
    expect(muster([entry('A', sheet(fresh))]).verdict).toBe('ready')
    expect(muster([entry('A', sheet({ current_hp: 25, max_hp: 30 }))]).verdict).toBe('short-rest')
    expect(muster([entry('A', sheet({ current_hp: 10, max_hp: 30 }))]).verdict).toBe('long-rest')
    expect(
      muster([entry('A', sheet(fresh)), entry('B', sheet({ current_hp: 0, max_hp: 30 }))]).verdict,
    ).toBe('down')

    const caster = { ...defaultSheetBody(), spell_slots: { '1': 3 } }
    expect(
      muster([entry('A', sheet({ ...fresh, sheet: caster, spell_slots_used: { '1': 3 } }))])
        .verdict,
    ).toBe('long-rest')
  })

  it('totals the coin in gold across readable sheets', () => {
    expect(muster([entry('A', sheet({ gp: 10, sp: 3 })), entry('B', sheet({ cp: 45 }))]).coin).toBe(
      10.75,
    )
  })
})

describe('watchRota', () => {
  it('deals the sharpest eyes out and back across three watches', () => {
    const { watches: rota } = watchRota([
      entry('A', withPerception(16)),
      entry('B', withPerception(15)),
      entry('C', withPerception(14)),
      entry('D', withPerception(13)),
      entry('E', withPerception(12)),
      entry('F', withPerception(11)),
    ])
    expect(rota.map((watch) => watch.name)).toEqual(['First watch', 'Middle watch', 'Last watch'])
    expect(rota.map((watch) => watch.keepers.map((keeper) => keeper.name))).toEqual([
      ['A', 'F'],
      ['B', 'E'],
      ['C', 'D'],
    ])
    expect(rota.map(watchPerception)).toEqual([16, 15, 14])
  })

  it('uses fewer watches for a small party and deals private sheets last', () => {
    const { watches } = watchRota([entry('Dray', null), entry('Sorrel', withPerception(13))])
    expect(watches).toEqual([
      { name: 'First watch', keepers: [{ id: 'sorrel', name: 'Sorrel', perception: 13 }] },
      { name: 'Last watch', keepers: [{ id: 'dray', name: 'Dray', perception: null }] },
    ])
    expect(watchPerception(watches[1])).toBeNull()
    expect(watchRota([entry('Solo', null)]).watches[0].name).toBe('All night')
    expect(watchRota([])).toEqual({ watches: [], resting: [] })
  })

  it('lets anyone at 0 hit points rest instead of standing a watch', () => {
    const rota = watchRota([
      entry('Cael', withPerception(16, { current_hp: 0, max_hp: 38 })),
      entry('Pip', withPerception(14)),
      entry('Wren', withPerception(10)),
    ])
    expect(rota.resting.map((keeper) => keeper.name)).toEqual(['Cael'])
    expect(rota.watches.map((watch) => watch.name)).toEqual(['First watch', 'Last watch'])
    expect(rota.watches.flatMap((watch) => watch.keepers.map((keeper) => keeper.name))).toEqual([
      'Pip',
      'Wren',
    ])
  })

  it('suggests no watches when everyone is down', () => {
    const rota = watchRota([entry('Cael', sheet({ current_hp: 0, max_hp: 38 }))])
    expect(rota.watches).toEqual([])
    expect(rota.resting).toHaveLength(1)
  })

  it('orders unknown perception after known, by name among equals', () => {
    const { watches } = watchRota([
      entry('Zed', null),
      entry('Ada', null),
      entry('Max', withPerception(9)),
    ])
    expect(watches.map((watch) => watch.keepers[0].name)).toEqual(['Max', 'Ada', 'Zed'])
  })
})
