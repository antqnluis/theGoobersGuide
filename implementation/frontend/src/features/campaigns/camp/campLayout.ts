/** Size of the authored panorama in base art pixels. */
export const panorama = { width: 960, height: 270 } as const

export type CampLocationId =
  'overview' | 'party' | 'characters' | 'adventures' | 'notes' | 'visions' | 'inbox' | 'settings'

export type CampLocation = {
  id: CampLocationId
  /** Accessible name of the destination, also the dialog's section. */
  label: string
  /** Name of the object in the scene, appended in the Places list. */
  place: string
  /** Where the object stands: bottom centre, in base art pixels from the panorama's top left. */
  world: { x: number; y: number }
  /** Size of the object's click target in base art pixels, standing on `world`. */
  hit: { width: number; height: number }
  /**
   * Where the label plate sits: above or below the object, centred or at its
   * right end, or beside its left edge at ground level.
   */
  plate: 'above' | 'below' | 'left'
  plateAlign: 'center' | 'end'
  ownerOnly: boolean
}

/** Static scenery drawn at fixed spots, never labeled or focusable. */
export type CampProp = {
  id: string
  x: number
  y: number
  flip?: boolean
  /** Draws the sprite this many times its size, to whole art pixels (default 1). */
  scale?: number
}

/**
 * The map table, the "Adventures" destination (47×35 sprite): just past the shrine, near the
 * front, so the whole camp (wagon to crates) fits one desktop view.
 */
export const mapTable: CampProp = { id: 'map-table', x: 660, y: 250 }

/** The journal crates, the "Notes & NPCs" destination (32×38 sprite), a step behind the table. */
export const journalCrates: CampProp = { id: 'journal-crates', x: 700, y: 238 }

/**
 * The notice board, the "Notices" destination (44×33 sprite): at the camp's left edge beside the
 * steward's wagon, where the tracks come in. It stays off the right end, which the dice dock covers.
 */
export const noticeBoard: CampProp = { id: 'notice-board', x: 140, y: 236 }

/** The board with its lantern lit and a fresh note pinned, drawn while Notices has anything waiting. */
export const noticeBoardLit = 'notice-board-lit'

/**
 * The shrine stone, the "Visions" destination (27×42 sprite): just clear of the bedroll ring's
 * right edge and of the map table, set back so it reads behind both.
 */
export const shrineStone: CampProp = { id: 'shrine-stone', x: 620, y: 234 }

/** The shrine's glowing sprite, drawn in its place while the viewer has new visions waiting. */
export const shrineStoneLit = 'shrine-stone-lit'

/** The one table that drives scene buttons, the Places list, and panel gating. */
export const campLocations: readonly CampLocation[] = [
  {
    id: 'overview',
    label: 'Overview',
    place: 'Campfire',
    world: { x: 480, y: 244 },
    // The pit and the flame, no taller, so the plate sits just over the fire.
    hit: { width: 56, height: 48 },
    plate: 'above',
    plateAlign: 'center',
    ownerOnly: false,
  },
  {
    id: 'party',
    label: 'Party',
    place: 'Bedroll circle',
    // The whole ring, front and back arcs; the campfire's own target sits above it.
    world: { x: 480, y: 264 },
    hit: { width: 232, height: 62 },
    // Beside the ring's left edge: above it, the plate would cover the sprites and their names.
    plate: 'left',
    plateAlign: 'center',
    ownerOnly: false,
  },
  {
    id: 'characters',
    label: 'My characters',
    place: 'Tent',
    // The tent's spot, and its 50×35 sprite at `tent.scale` (1.3), rounded to whole art pixels.
    world: { x: 300, y: 246 },
    hit: { width: 65, height: 46 },
    plate: 'above',
    plateAlign: 'center',
    ownerOnly: false,
  },
  {
    id: 'adventures',
    label: 'Adventures',
    place: 'Map table',
    // The table's spot, and its 47×35 sprite, rounded up to a comfortable target.
    world: { x: mapTable.x, y: mapTable.y },
    hit: { width: 52, height: 42 },
    plate: 'above',
    plateAlign: 'center',
    ownerOnly: false,
  },
  {
    id: 'notes',
    label: 'Notes & NPCs',
    place: 'Journal crates',
    // The crates' spot, and their 32×38 sprite, rounded up to a comfortable target.
    world: { x: journalCrates.x, y: journalCrates.y },
    hit: { width: 40, height: 46 },
    plate: 'above',
    plateAlign: 'center',
    ownerOnly: false,
  },
  {
    id: 'visions',
    label: 'Visions',
    place: 'Shrine stone',
    // The stone's spot, and its 27×42 sprite, rounded up to a comfortable target.
    world: { x: shrineStone.x, y: shrineStone.y },
    hit: { width: 40, height: 46 },
    plate: 'above',
    plateAlign: 'center',
    // Every member reads their own visions; the campaign owner also gets the DM's tab.
    ownerOnly: false,
  },
  {
    id: 'inbox',
    label: 'Notices',
    place: 'Notice board',
    // The board's spot, and its 44×33 sprite, rounded up to a comfortable target.
    world: { x: noticeBoard.x, y: noticeBoard.y },
    hit: { width: 52, height: 40 },
    plate: 'above',
    plateAlign: 'center',
    // Every member reads their own notices.
    ownerOnly: false,
  },
  {
    id: 'settings',
    label: 'Campaign settings',
    place: 'Steward’s wagon',
    world: { x: 230, y: 226 },
    // Narrower than the sprite: the tent stands in front of its right end.
    hit: { width: 88, height: 80 },
    plate: 'above',
    plateAlign: 'center',
    ownerOnly: true,
  },
]

export function availableLocations(isOwner: boolean): CampLocation[] {
  return campLocations.filter(({ ownerOnly }) => !ownerOnly || isOwner)
}

/** Resolve a selection to a location the viewer may open, or null. */
export function resolveLocation(id: CampLocationId | null, isOwner: boolean): CampLocation | null {
  if (!id) return null
  return availableLocations(isOwner).find((location) => location.id === id) ?? null
}

/** Owner-only objects stay parked, unlabeled scenery for everyone else. */
export function parkedLocations(isOwner: boolean): CampLocation[] {
  return campLocations.filter(({ ownerOnly }) => ownerOnly && !isOwner)
}

/**
 * The panorama column the resting camera centres on: midway between the wagon's left
 * edge and the crates' right edge, so a desktop view shows every destination at once.
 */
export const restFocusX = 447

/**
 * Where a narrower view rests: midway between the tent's left edge and the crates' right
 * edge, the places every member uses, with the fire and its ring between them.
 */
export const compactFocusX = 492

/** Scenery that is not a destination, drawn at fixed spots and never labeled or focusable. */
export const dormantProps: readonly CampProp[] = []

/** Where the high-road waystone stands, a pointer shortcut back to the galaxy. */
export const waystone: CampProp = { id: 'waystone', x: 880, y: 252 }

/** The waystone's click target in base art pixels, standing on its spot (the sprite is 44×60). */
export const waystoneHit = { width: 44, height: 60 } as const

/** The player's tent, the "My characters" destination, drawn a little larger than its 50×35 sprite. */
export const tent: CampProp = { id: 'empty-tent', x: 300, y: 246, scale: 1.3 }

/** The steward's wagon, behind the tent: a destination for owners and parked scenery for members. */
export const wagon: CampProp = { id: 'wagon', x: 230, y: 226 }

/** The stone-ringed fire pit; the flame itself is drawn in code. */
export const firePit: CampProp = { id: 'firepit', x: 480, y: 244 }

/** The six bedroll colours, used in turn around the ring. */
export const bedrollColours = ['red', 'blue', 'green', 'purple', 'gold', 'cream'] as const

/**
 * The bedroll ring around the fire, in the order it fills: the front arc from the middle
 * out, then a back arc that flanks the pit (never behind it, where the pit would hide the
 * sleeper). Bedrolls right of the fire are mirrored so every sleeper faces the flames.
 * Seats sit in the body of each bedroll, 5 px toward the fire and 8 px up, so the legs rest
 * on the mat; neighbouring seats are at least 30 px apart or a full plate's height apart, so
 * name plates never overlap.
 */
export const bedrollRing: readonly { x: number; y: number; flip: boolean }[] = [
  { x: 440, y: 262, flip: false },
  { x: 520, y: 262, flip: true },
  { x: 408, y: 257, flip: false },
  { x: 552, y: 257, flip: true },
  { x: 378, y: 251, flip: false },
  { x: 582, y: 251, flip: true },
  { x: 426, y: 230, flip: false },
  { x: 534, y: 230, flip: true },
  { x: 396, y: 237, flip: false },
  { x: 564, y: 237, flip: true },
]

/** Where a sleeper sits on a bedroll. */
function seatOn(bedroll: { x: number; y: number; flip: boolean }) {
  return { x: bedroll.x + (bedroll.flip ? -5 : 5), y: bedroll.y - 8 }
}

/** Seats around the fire, one on every bedroll of the ring, in the order they fill. */
export const partySeats: readonly { x: number; y: number }[] = bedrollRing.map(seatOn)

/** The fewest bedrolls laid out, so even a party of one sits in a ring. */
export const minBedrolls = 4

/**
 * The bedrolls laid out for a party of `seated`: one for each sleeper, rounded up to an even
 * number so the ring stays balanced, and never fewer than `minBedrolls`. Each is a prop drawn
 * with one of the six colours in turn.
 */
export function bedrollsFor(seated: number): CampProp[] {
  const count = Math.min(bedrollRing.length, Math.max(minBedrolls, seated + (seated % 2)))
  return bedrollRing.slice(0, count).map(({ x, y, flip }, index) => ({
    id: `bedroll-${bedrollColours[index % bedrollColours.length]}`,
    x,
    y,
    flip,
  }))
}

/** Every bedroll the ring can hold, for loading their sprites and outlining the circle. */
export const bedrolls: readonly CampProp[] = bedrollsFor(bedrollRing.length)

export type RosterMember = {
  profile_id: string
  role: string
  username: string | null
}

export type SeatedMember = {
  member: RosterMember
  seat: (typeof partySeats)[number]
  /** The bedroll under the seat. */
  bedroll: (typeof bedrollRing)[number]
  label: string
}

/** What a seat is called when its player has no active character. */
export const lostSoulLabel = 'Lost Soul'

/**
 * Seats up to ten real roster members around the fire, each on a bedroll. The owner sits first and
 * the rest follow in profile order, so seating is stable between loads. The
 * remainder is reported as a count for the "+N" marker. A seat is named for the player's
 * active character when `characterNames` has one for them, and as a Lost Soul otherwise.
 */
export function seatParty(
  roster: readonly RosterMember[],
  characterNames?: ReadonlyMap<string, string>,
) {
  const ordered = roster.toSorted(
    (first, second) =>
      Number(second.role === 'owner') - Number(first.role === 'owner') ||
      first.profile_id.localeCompare(second.profile_id),
  )
  const seated: SeatedMember[] = ordered.slice(0, partySeats.length).map((member, index) => ({
    member,
    seat: partySeats[index],
    bedroll: bedrollRing[index],
    label: characterNames?.get(member.profile_id) ?? lostSoulLabel,
  }))
  return { seated, overflow: Math.max(0, ordered.length - partySeats.length) }
}
