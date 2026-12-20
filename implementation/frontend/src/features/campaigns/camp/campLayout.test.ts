import { describe, expect, it } from 'vitest'
import {
  availableLocations,
  campLocations,
  bedrolls,
  dormantProps,
  journalCrates,
  mapTable,
  noticeBoard,
  firePit,
  panorama,
  parkedLocations,
  partySeats,
  resolveLocation,
  seatParty,
  shrineStone,
  shrineStoneLit,
  restFocusX,
  compactFocusX,
  tent,
  wagon,
  waystone,
  type RosterMember,
} from './campLayout'

const member = (
  index: number,
  role = 'member',
  username: string | null = `p${index}`,
): RosterMember => ({
  profile_id: `profile-${String(index).padStart(3, '0')}`,
  role,
  username,
})

describe('owner gating', () => {
  it('offers the wagon to owners only, and the shrine to every member', () => {
    expect(availableLocations(true).map(({ id }) => id)).toEqual([
      'overview',
      'party',
      'characters',
      'adventures',
      'notes',
      'visions',
      'inbox',
      'settings',
    ])
    expect(availableLocations(false).map(({ id }) => id)).toEqual([
      'overview',
      'party',
      'characters',
      'adventures',
      'notes',
      'visions',
      'inbox',
    ])
    expect(parkedLocations(false).map(({ id }) => id)).toEqual(['settings'])
    expect(parkedLocations(true)).toEqual([])
  })

  it('refuses to resolve an owner-only destination for a member', () => {
    expect(resolveLocation('settings', false)).toBeNull()
    expect(resolveLocation('settings', true)?.id).toBe('settings')
    expect(resolveLocation(null, true)).toBeNull()
  })
})

describe('layout table', () => {
  it('places every destination, seat, and prop inside the panorama', () => {
    const points = [
      ...campLocations.map(({ world }) => world),
      ...partySeats,
      ...[
        wagon,
        tent,
        mapTable,
        journalCrates,
        shrineStone,
        firePit,
        waystone,
        ...bedrolls,
        ...dormantProps,
      ],
    ]
    for (const { x, y } of points) {
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(panorama.width)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(panorama.height)
    }
  })

  it('stands the wagon behind the tent, both west of the ring', () => {
    expect(wagon.y).toBeLessThan(tent.y)
    expect(wagon.x).toBeLessThan(tent.x)
    expect(campLocations.find(({ id }) => id === 'settings')?.world).toEqual({
      x: wagon.x,
      y: wagon.y,
    })
  })

  it('fits every destination, wagon to crates, in a 600 px wide view at rest', () => {
    // Sprite widths: wagon 104, crates 32, drawn from x - floor(width / 2).
    const west = wagon.x - 52
    const east = journalCrates.x - 16 + 32
    expect(east - west).toBeLessThanOrEqual(600 - 2 * 30)
    expect(restFocusX).toBe(Math.round((west + east) / 2))
    // Without the wagon (a narrower view), the tent to the crates fits 512 px.
    const tentWest = tent.x - Math.round((50 * tent.scale!) / 2)
    expect(east - tentWest).toBeLessThanOrEqual(512 - 2 * 30)
    expect(compactFocusX).toBe(Math.round((tentWest + east) / 2))
  })

  it('has unique seats and no dormant prop that is a destination', () => {
    expect(new Set(partySeats.map(({ x, y }) => `${x},${y}`)).size).toBe(partySeats.length)
    expect(dormantProps.map(({ id }) => id)).not.toContain('settings')
  })

  it('makes the tent a destination for everyone, with a target that covers its larger sprite', () => {
    const location = campLocations.find(({ id }) => id === 'characters')
    expect(location).toMatchObject({
      label: 'My characters',
      place: 'Tent',
      world: { x: tent.x, y: tent.y },
      hit: { width: Math.round(50 * tent.scale!), height: Math.round(35 * tent.scale!) },
      ownerOnly: false,
    })
    expect(tent.scale).toBeGreaterThan(1)
    expect(tent.id).toBe('empty-tent')
    expect(dormantProps.map(({ id }) => id)).not.toContain('empty-tent')
    expect(resolveLocation('characters', false)?.id).toBe('characters')
  })
})

describe('journal crates', () => {
  it('are the Notes destination for everyone, with a target that covers the 32×38 sprite', () => {
    expect(campLocations.find(({ id }) => id === 'notes')).toEqual({
      id: 'notes',
      label: 'Notes & NPCs',
      place: 'Journal crates',
      world: { x: journalCrates.x, y: journalCrates.y },
      hit: { width: 40, height: 46 },
      plate: 'above',
      plateAlign: 'center',
      ownerOnly: false,
    })
    expect(journalCrates.id).toBe('journal-crates')
    expect(resolveLocation('notes', false)?.id).toBe('notes')
  })

  it('are no longer dormant scenery', () => {
    expect(dormantProps.map(({ id }) => id)).not.toContain('journal-crates')
  })
})

describe('notice board', () => {
  it('is the Notices destination for every member, with a target that covers the 44×33 sprite', () => {
    expect(campLocations.find(({ id }) => id === 'inbox')).toEqual({
      id: 'inbox',
      label: 'Notices',
      place: 'Notice board',
      world: { x: noticeBoard.x, y: noticeBoard.y },
      hit: { width: 52, height: 40 },
      plate: 'above',
      plateAlign: 'center',
      ownerOnly: false,
    })
    expect(noticeBoard.id).toBe('notice-board')
    expect(resolveLocation('inbox', true)?.id).toBe('inbox')
    expect(resolveLocation('inbox', false)?.id).toBe('inbox')
  })

  it('stands left of the wagon without covering it', () => {
    // Sprite widths: board 44, wagon 104, drawn from x - floor(width / 2).
    const left = (prop: { x: number }, width: number) => prop.x - Math.floor(width / 2)
    const boardRight = left(noticeBoard, 44) + 44
    expect(boardRight).toBeLessThan(left(wagon, 104))
  })
})

describe('map table', () => {
  it('is the Adventures destination for everyone, with a target that covers the 47×35 sprite', () => {
    expect(campLocations.find(({ id }) => id === 'adventures')).toEqual({
      id: 'adventures',
      label: 'Adventures',
      place: 'Map table',
      world: { x: mapTable.x, y: mapTable.y },
      hit: { width: 52, height: 42 },
      plate: 'above',
      plateAlign: 'center',
      ownerOnly: false,
    })
    expect(mapTable.id).toBe('map-table')
    expect(resolveLocation('adventures', false)?.id).toBe('adventures')
  })

  it('is no longer dormant scenery, so nothing is dormant any more', () => {
    expect(dormantProps).toEqual([])
  })
})

describe('shrine stone', () => {
  it('is the Visions destination for every member', () => {
    expect(campLocations.find(({ id }) => id === 'visions')).toEqual({
      id: 'visions',
      label: 'Visions',
      place: 'Shrine stone',
      world: { x: shrineStone.x, y: shrineStone.y },
      hit: { width: 40, height: 46 },
      plate: 'above',
      plateAlign: 'center',
      ownerOnly: false,
    })
    expect(shrineStone.id).toBe('shrine-stone')
    expect(shrineStoneLit).toBe('shrine-stone-lit')
    expect(resolveLocation('visions', true)?.id).toBe('visions')
    expect(resolveLocation('visions', false)?.id).toBe('visions')
  })

  it('stands between the last bedroll and the map table without covering either', () => {
    // Sprite widths: bedroll 43, shrine 27, map table 47, drawn from x - floor(width / 2).
    const left = (prop: { x: number }, width: number) => prop.x - Math.floor(width / 2)
    const bedrollRight = Math.max(...bedrolls.map((bedroll) => left(bedroll, 43) + 43))
    expect(left(shrineStone, 27)).toBeGreaterThan(bedrollRight)
    expect(left(shrineStone, 27) + 27).toBeLessThan(left(mapTable, 47))
  })

  it('stands back from the map table, which is drawn in front of it', () => {
    expect(shrineStone.y).toBeLessThan(mapTable.y)
  })
})

describe('seatParty', () => {
  it('seats nobody for an empty roster', () => {
    expect(seatParty([])).toEqual({ seated: [], overflow: 0 })
  })

  it('seats the owner first, then members in profile order', () => {
    const { seated } = seatParty([member(3), member(1), member(2, 'owner'), member(0)])
    expect(seated.map(({ member: { profile_id } }) => profile_id)).toEqual([
      'profile-002',
      'profile-000',
      'profile-001',
      'profile-003',
    ])
    expect(seated[0].seat).toEqual(partySeats[0])
  })

  it('caps at ten seats and counts the overflow of a 32-member roster', () => {
    const roster = Array.from({ length: 32 }, (_, index) => member(index))
    const { seated, overflow } = seatParty(roster)
    expect(seated).toHaveLength(10)
    expect(overflow).toBe(22)
    expect(new Set(seated.map(({ seat }) => seat)).size).toBe(10)
  })

  it('does not mutate its input', () => {
    const roster = [member(2), member(1)]
    seatParty(roster)
    expect(roster.map(({ profile_id }) => profile_id)).toEqual(['profile-002', 'profile-001'])
  })

  it('names a seat without an active character a Lost Soul', () => {
    const { seated } = seatParty(
      [member(1, 'owner', 'ada'), member(2)],
      new Map([['profile-002', 'Wren']]),
    )
    expect(seated.map(({ label }) => label)).toEqual(['Lost Soul', 'Wren'])
  })
})
