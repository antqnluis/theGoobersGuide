// A member's party character, from the characters the signed-in member's own query returned
// (row-level security already limits that list to what this member may see).

import type { CharacterSummary } from '../../characters/characterTypes'

/** The character a member brings to the party: active and opted in (at most one). */
export function partyCharacterOf(characters: readonly CharacterSummary[], profileId: string) {
  return characters.find(
    (character) =>
      character.owner_id === profileId && character.status === 'active' && character.in_party,
  )
}
