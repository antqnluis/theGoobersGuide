import { useQuery } from '@tanstack/react-query'
import { characterSheetOptions } from './characterQueries'
import type { CharacterSummary } from './characterTypes'
import { SpellBookView } from './SpellBookView'
import type { useCharacterActions } from './useCharacterActions'

/** A character's spells on a page of their own, opened from the sheet's Spells tab. */
export function CharacterSpellPage({
  actions,
  character,
  userId,
}: {
  actions: Pick<ReturnType<typeof useCharacterActions>, 'saveSlotsUsed' | 'pendingAction'>
  character: CharacterSummary
  userId: string
}) {
  const query = useQuery(characterSheetOptions(character.id, userId))
  const owner = character.owner_id === userId

  if (query.isPending) {
    return (
      <p className="journal-status" role="status">
        Loading spells…
      </p>
    )
  }
  if (query.isError) {
    return (
      <div className="journal-status journal-status--error" role="alert">
        <p>The spells could not be loaded.</p>
        <button
          className="journal-button journal-button--secondary"
          onClick={() => query.refetch()}
          type="button"
        >
          Try again
        </button>
      </div>
    )
  }
  if (!query.data) {
    return <p className="journal-status">This sheet is no longer available.</p>
  }

  return (
    <div className="spell-page">
      <SpellBookView
        body={query.data.sheet}
        characterId={owner ? character.id : null}
        disabled={actions.pendingAction !== null}
        onChangeSlots={owner ? (next) => void actions.saveSlotsUsed(character.id, next) : undefined}
        rollable={owner}
        used={query.data.spell_slots_used}
      />
    </div>
  )
}
