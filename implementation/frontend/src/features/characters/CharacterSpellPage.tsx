import { useQuery } from '@tanstack/react-query'
import { characterSheetOptions } from './characterQueries'
import type { CharacterSummary } from './characterTypes'
import { SpellBookView } from './SpellBookView'
import { togglePrepared } from './spellEntries'
import type { useCharacterActions } from './useCharacterActions'

/** A character's spells on a page of their own, opened from the sheet's Spells tab. */
export function CharacterSpellPage({
  actions,
  character,
  onNotice,
  userId,
}: {
  actions: Pick<ReturnType<typeof useCharacterActions>, 'saveSlots' | 'saveSheet' | 'pendingAction'>
  character: CharacterSummary
  /** The journal's toast, which confirms each cast. */
  onNotice?: (notice: string) => void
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

  const sheet = query.data
  return (
    <div className="spell-page">
      <SpellBookView
        body={sheet.sheet}
        characterId={owner ? character.id : null}
        disabled={actions.pendingAction !== null}
        onNotice={owner ? onNotice : undefined}
        onChangeSlots={
          owner ? (used, casts) => actions.saveSlots(character.id, used, casts) : undefined
        }
        onTogglePrepared={
          owner
            ? (spell) =>
                void actions.saveSheet(
                  character.id,
                  togglePrepared(sheet.sheet, spell.id),
                  sheet.updated_at,
                )
            : undefined
        }
        rollable={owner}
        slots={{ used: sheet.spell_slots_used, casts: sheet.spell_slot_casts }}
      />
    </div>
  )
}
