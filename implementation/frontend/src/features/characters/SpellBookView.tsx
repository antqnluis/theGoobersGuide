import type { CharacterSheetBody, SpellSlots } from './characterTypes'
import { SpellList } from './SpellList'
import { SpellSlotTracker } from './SpellSlotTracker'
import { StructuredSpells } from './StructuredSpells'

/**
 * Everything a spell caster reads at the table: the slots, the structured spells, and the
 * free-text spell notes. With no spells written anywhere it says so.
 */
export function SpellBookView({
  body,
  used,
  characterId,
  rollable,
  onChangeSlots,
  disabled = false,
}: {
  body: Pick<CharacterSheetBody, 'spells' | 'spell_list' | 'spell_slots'>
  used: SpellSlots
  characterId: string | null
  rollable: boolean
  /** Given, the slots can be spent and restored; without it they only read. */
  onChangeSlots?: (used: SpellSlots) => void
  disabled?: boolean
}) {
  const hasList = body.spell_list.length > 0
  const hasNotes = body.spells.trim() !== ''
  return (
    <>
      <SpellSlotTracker
        disabled={disabled}
        max={body.spell_slots}
        onChange={onChangeSlots}
        used={used}
      />
      <StructuredSpells characterId={characterId} rollable={rollable} spells={body.spell_list} />
      {hasList && hasNotes && <h4 className="spell-notes-title">Spell notes</h4>}
      {(hasNotes || !hasList) && (
        <SpellList characterId={characterId} rollable={rollable} text={body.spells} />
      )}
    </>
  )
}
