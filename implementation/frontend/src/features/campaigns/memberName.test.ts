import { describe, expect, it } from 'vitest'
import { memberHandle, memberLabel, memberName, withCharacterNames } from './memberName'

describe('memberName', () => {
  it('names a player for their active character, or as a Lost Soul', () => {
    expect(memberName({ character_name: 'Aria' })).toBe('Aria')
    expect(memberName({ character_name: null })).toBe('Lost Soul')
    expect(memberName({ character_name: '' })).toBe('Lost Soul')
    expect(memberName({})).toBe('Lost Soul')
  })
})

describe('memberHandle', () => {
  it('shows the username beside a different name', () => {
    expect(memberHandle({ username: 'player_two', character_name: 'Aria' })).toBe('player_two')
    expect(memberHandle({ username: 'player_two', character_name: null })).toBe('player_two')
    expect(memberHandle({ username: 'player_two', character_name: 'player_two' })).toBeNull()
    expect(memberHandle({ username: null, character_name: 'Aria' })).toBeNull()
  })
})

describe('memberLabel', () => {
  it('pairs the name with the username so Lost Souls stay distinguishable', () => {
    expect(memberLabel({ username: 'player_two', character_name: null })).toBe(
      'Lost Soul (player_two)',
    )
    expect(memberLabel({ username: null, character_name: 'Aria' })).toBe('Aria')
  })
})

describe('withCharacterNames', () => {
  it("fills each member's character name from the owner map", () => {
    expect(
      withCharacterNames([{ profile_id: 'a' }, { profile_id: 'b' }], new Map([['a', 'Aria']])),
    ).toEqual([
      { profile_id: 'a', character_name: 'Aria' },
      { profile_id: 'b', character_name: null },
    ])
  })
})
