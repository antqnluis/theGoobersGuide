import { describe, expect, it } from 'vitest'
import {
  bedrollRing,
  bedrolls,
  firePit,
  journalCrates,
  shrineStone,
  shrineStoneLit,
  mapTable,
  noticeBoard,
  noticeBoardLit,
  partySeats,
  tent,
  wagon,
  type RosterMember,
} from './campLayout'
import { encodeSprite } from './customSprite'
import { figureSize, outlineTargets, partyFigures, spriteIdFor } from './campParty'

const member = (index: number, role = 'member', username: string | null = `player_${index}`) =>
  ({
    profile_id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    role,
    username,
  }) satisfies RosterMember

describe('partyFigures', () => {
  it('draws no one for an empty roster, as while loading or after an error', () => {
    expect(partyFigures([])).toEqual({ figures: [], overflow: 0 })
  })

  it('seats the owner first with character names and a seeded look per profile', () => {
    const roster = [member(2), member(1, 'owner', 'game_master'), member(3, 'member', null)]
    const names = new Map([
      [roster[1].profile_id, 'Brand'],
      [roster[0].profile_id, 'Wren'],
    ])
    const { figures, overflow } = partyFigures(roster, names)
    expect(overflow).toBe(0)
    expect(figures.map(({ label }) => label)).toEqual(['Brand', 'Wren', 'Lost Soul'])
    expect(figures[0].id).toBe(roster[1].profile_id)
    expect(figures.map(({ x, y }) => ({ x, y }))).toEqual(partySeats.slice(0, 3))
    expect(figures[0].spriteId).toBe(spriteIdFor(figures[0].look))
    expect(partyFigures(roster, names).figures).toEqual(figures)
  })

  it("names a seat for its player's active character, and as a Lost Soul otherwise", () => {
    const roster = [member(1, 'owner', 'game_master'), member(2), member(3, 'member', null)]
    const names = new Map([
      [roster[0].profile_id, 'Brand'],
      [roster[2].profile_id, 'Wren'],
    ])
    expect(partyFigures(roster, names).figures.map(({ label }) => label)).toEqual([
      'Brand',
      'Lost Soul',
      'Wren',
    ])
    expect(partyFigures(roster, new Map()).figures.map(({ label }) => label)).toEqual([
      'Lost Soul',
      'Lost Soul',
      'Lost Soul',
    ])
  })

  it('draws an uploaded sprite for that player only, and ignores one it cannot read', () => {
    const roster = [member(1, 'owner', 'game_master'), member(2), member(3)]
    const sprite = encodeSprite(new Uint8ClampedArray(16 * 16 * 4).fill(255))!
    const { figures } = partyFigures(
      roster,
      undefined,
      undefined,
      new Map([
        [roster[1].profile_id, sprite],
        [roster[2].profile_id, 'not a sprite'],
      ]),
    )
    const defaults = partyFigures(roster).figures
    expect(figures[0].custom).toBeNull()
    expect(figures[0].spriteId).toBe(defaults[0].spriteId)
    expect(figures[1].custom).toBe(sprite)
    expect(figures[1].spriteId).toMatch(/^custom-/)
    expect(figures[1].spriteId).not.toBe(defaults[1].spriteId)
    expect(figures[2].custom).toBeNull()
    expect(figures[2].spriteId).toBe(defaults[2].spriteId)
  })

  it('draws a saved look in place of the default for that player only', () => {
    const roster = [member(1, 'owner', 'game_master'), member(2)]
    const chosen = { cloak: 7, skin: 4, headwear: 'bare', pack: 'none' } as const
    const { figures } = partyFigures(roster, undefined, new Map([[roster[1].profile_id, chosen]]))
    const defaults = partyFigures(roster).figures
    expect(figures[0].look).toEqual(defaults[0].look)
    expect(figures[1].look).toEqual(chosen)
    expect(figures[1].spriteId).toBe(spriteIdFor(chosen))
    expect(figures[1].spriteId).not.toBe(defaults[1].spriteId)
  })

  it('seats ten of 32 members and counts the rest', () => {
    const roster = Array.from({ length: 32 }, (_, index) => member(index))
    const { figures, overflow } = partyFigures(roster)
    expect(figures).toHaveLength(partySeats.length)
    expect(new Set(figures.map(({ id }) => id)).size).toBe(partySeats.length)
    expect(overflow).toBe(32 - partySeats.length)
  })

  it('faces every figure toward the fire', () => {
    const { figures } = partyFigures(Array.from({ length: 10 }, (_, index) => member(index)))
    for (const figure of figures) expect(figure.flip).toBe(figure.x > firePit.x)
    expect(figures.some(({ flip }) => flip)).toBe(true)
    expect(figures.some(({ flip }) => !flip)).toBe(true)
  })

  it('seats every figure on a bedroll and draws it after that bedroll', () => {
    const { figures } = partyFigures(Array.from({ length: 10 }, (_, index) => member(index)))
    figures.forEach((figure, index) => {
      expect(figure.depth).toBe(bedrollRing[index].y)
      // Within the bedroll's 43 px body.
      expect(Math.abs(figure.x - bedrollRing[index].x)).toBeLessThan(21)
      expect(figure.y).toBeLessThan(bedrollRing[index].y)
    })
  })

  it('keeps every seat behind the fire clear of the pit so nobody is hidden by it', () => {
    const pitHalf = 28
    for (const seat of partySeats.filter(({ y }) => y < firePit.y)) {
      expect(Math.abs(seat.x - firePit.x) - 8).toBeGreaterThanOrEqual(pitHalf)
    }
  })
})

describe('party seats', () => {
  it('never put two sprites on top of each other', () => {
    for (const [index, seat] of partySeats.entries()) {
      for (const other of partySeats.slice(index + 1)) {
        const apart = Math.abs(seat.x - other.x) >= figureSize.width
        const stacked = Math.abs(seat.y - other.y) >= figureSize.height
        expect(apart || stacked, `${seat.x},${seat.y} and ${other.x},${other.y}`).toBe(true)
      }
    }
  })
})

describe('outlineTargets', () => {
  const { figures } = partyFigures([member(1), member(2)])

  it('outlines the object behind each destination', () => {
    expect(outlineTargets('overview', figures)).toEqual(new Set([firePit.id]))
    expect(outlineTargets('characters', figures)).toEqual(new Set([tent.id]))
    expect(outlineTargets('settings', figures)).toEqual(new Set([wagon.id]))
    expect(outlineTargets('adventures', figures)).toEqual(new Set([mapTable.id]))
    expect(outlineTargets('notes', figures)).toEqual(new Set([journalCrates.id]))
    expect(outlineTargets('visions', figures)).toEqual(new Set([shrineStone.id, shrineStoneLit]))
    expect(outlineTargets('inbox', figures)).toEqual(new Set([noticeBoard.id, noticeBoardLit]))
    expect(outlineTargets(null, figures).size).toBe(0)
  })

  it('outlines every bedroll and seated figure for the party', () => {
    const targets = outlineTargets('party', figures)
    for (const roll of bedrolls) expect(targets.has(roll.id)).toBe(true)
    for (const figure of figures) expect(targets.has(figure.spriteId)).toBe(true)
  })
})
