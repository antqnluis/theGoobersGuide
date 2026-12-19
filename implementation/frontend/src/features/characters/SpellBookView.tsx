import { useEffect, useState } from 'react'
import type {
  CharacterSheetBody,
  CharacterSpell,
  SpellSlotCasts,
  SpellSlotLevel,
  SpellSlots,
} from './characterTypes'
import { SpellList } from './SpellList'
import {
  castSpell,
  levelName,
  slotLevels,
  slotsLeft,
  spentLabels,
  type SlotState,
} from './spellSlots'
import type { FreshSlot } from './SpellSlotTracker'
import { StructuredSpells } from './StructuredSpells'

/** How long the slot just cast into stays highlighted, in milliseconds. */
const freshTime = 4000

/**
 * Everything a spell caster reads at the table: a section per spell level with its slots (and
 * what was cast into them) above its spells, then the free-text spell notes. With no spells
 * written anywhere it says so. A cast is confirmed through `onNotice` (the journal's toast).
 */
export function SpellBookView({
  body,
  slots,
  characterId,
  rollable,
  onChangeSlots,
  onTogglePrepared,
  onNotice,
  disabled = false,
}: {
  body: Pick<CharacterSheetBody, 'spells' | 'spell_list' | 'spell_slots'>
  slots: SlotState
  characterId: string | null
  rollable: boolean
  /** Given, slots can be cast into, given back, and restored; without it they only read. */
  onChangeSlots?: (
    used: SpellSlots,
    casts: SpellSlotCasts,
  ) => Promise<boolean | undefined> | boolean | undefined
  /** Given, spells can be marked prepared or not. */
  onTogglePrepared?: (spell: CharacterSpell) => void
  /** Announces a cast, e.g. "Shield cast with a 1st level slot · 1 left". */
  onNotice?: (text: string) => void
  disabled?: boolean
}) {
  const [fresh, setFresh] = useState<FreshSlot | null>(null)
  const max = body.spell_slots

  useEffect(() => {
    if (!fresh) return
    const timer = window.setTimeout(() => setFresh(null), freshTime)
    return () => window.clearTimeout(timer)
  }, [fresh])

  const change = onChangeSlots
    ? (next: SlotState) => {
        setFresh(null)
        void onChangeSlots(next.used, next.casts)
      }
    : undefined

  const cast = onChangeSlots
    ? async (level: SpellSlotLevel, name?: string) => {
        const next = castSpell(max, slots, level, name)
        if (next === slots) return
        const saved = await onChangeSlots(next.used, next.casts)
        if (saved === false) return
        const labels = spentLabels(max, next, level)
        const at = name ? labels.findLastIndex((label) => label.named) : labels.length - 1
        const left = slotsLeft(max, next.used, level)
        const slot = `${levelName(level)} slot`
        setFresh({ level, at })
        onNotice?.(`${name ? `${name} cast with a ${slot}` : `${slot} spent`} · ${left} left`)
      }
    : undefined

  const hasLedger = body.spell_list.length > 0 || slotLevels(max).length > 0
  const hasNotes = body.spells.trim() !== ''
  return (
    <>
      <StructuredSpells
        characterId={characterId}
        rollable={rollable}
        slots={{
          max,
          slots,
          fresh,
          onCast: cast ? (level, name) => void cast(level, name) : undefined,
          onChange: change,
          onTogglePrepared: cast ? onTogglePrepared : undefined,
          disabled,
        }}
        spells={body.spell_list}
      />
      {hasLedger && hasNotes && <h4 className="spell-notes-title">Spell notes</h4>}
      {(hasNotes || !hasLedger) && (
        <SpellList characterId={characterId} rollable={rollable} text={body.spells} />
      )}
    </>
  )
}
