import { DiceText } from '../dice/TextWithDice'
import { RollButton } from '../dice/RollButton'
import { useId, useState } from 'react'
import type { CharacterSpell, SpellSlotLevel, SpellSlots } from './characterTypes'
import { PixelIcon } from './PixelIcon'
import { groupSpells, spellDamageRoll, spellFacts, spellLevelLabel } from './spellEntries'
import { castLevelsFor, ordinal, slotLevels, slotsLeft, type SlotState } from './spellSlots'
import { SlotMeter, SpentSlots, type FreshSlot } from './SpellSlotTracker'

/**
 * The character's slots, and what the owner can do with them: cast (naming a spell or not), give
 * slots back, and mark spells prepared. Without the handlers the slots only read.
 */
export type SpellSlotControls = {
  max: SpellSlots
  slots: SlotState
  fresh?: FreshSlot | null
  onCast?: (level: SpellSlotLevel, name?: string) => void
  onChange?: (next: SlotState) => void
  onTogglePrepared?: (spell: CharacterSpell) => void
  disabled?: boolean
}

const noSlots: SpellSlotControls = { max: {}, slots: { used: {}, casts: {} } }

/**
 * The spell book as one ledger, a section per level (cantrips first): the level's slots and what
 * was cast into them head the section, and its spells follow as rows, each with its facts, its
 * damage dice as a roll button, the owner's Prepared and Cast controls, and its description
 * folded under it. A level with slots but no spells still shows its slots.
 */
export function StructuredSpells({
  spells,
  characterId,
  rollable = true,
  slots = noSlots,
}: {
  spells: readonly CharacterSpell[]
  characterId?: string | null
  /** False on another player's sheet: dice stay plain text. */
  rollable?: boolean
  slots?: SpellSlotControls
}) {
  const groups = new Map(groupSpells(spells).map((group) => [group.level, group.spells]))
  for (const level of slotLevels(slots.max)) {
    if (!groups.has(Number(level))) groups.set(Number(level), [])
  }
  const levels = [...groups.keys()].toSorted((a, b) => a - b)
  if (levels.length === 0) return null

  return (
    <div className="spell-levels">
      {levels.map((level) => (
        <SpellLevel
          characterId={characterId}
          key={level}
          level={level}
          rollable={rollable}
          slots={slots}
          spells={groups.get(level) ?? []}
        />
      ))}
    </div>
  )
}

function SpellLevel({
  level,
  spells,
  slots,
  characterId,
  rollable,
}: {
  level: number
  spells: readonly CharacterSpell[]
  slots: SpellSlotControls
  characterId?: string | null
  rollable: boolean
}) {
  const titleId = useId()
  const slotLevel = String(level) as SpellSlotLevel
  const hasSlots = level > 0 && (slots.max[slotLevel] ?? 0) > 0
  const empty = hasSlots && slotsLeft(slots.max, slots.slots.used, slotLevel) === 0
  const slotProps = { ...slots, level: slotLevel }

  return (
    <section
      aria-labelledby={titleId}
      className="spell-level"
      data-cantrip={level === 0 || undefined}
      data-empty={empty || undefined}
    >
      <header className="spell-level__head">
        <span aria-hidden="true" className="spell-level__mark">
          {level === 0 ? 'C' : level}
        </span>
        <h4 id={titleId}>{spellLevelLabel(level)}</h4>
        {hasSlots ? (
          <SlotMeter {...slotProps} />
        ) : (
          <span className="spell-level__note">{level === 0 ? 'At will' : 'No slots'}</span>
        )}
      </header>
      {hasSlots && <SpentSlots {...slotProps} />}
      {spells.length > 0 && (
        <ul className="spell-level__spells">
          {spells.map((spell) => (
            <SpellRow
              characterId={characterId}
              key={spell.id}
              rollable={rollable}
              slots={slots}
              spell={spell}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function SpellRow({
  spell,
  slots,
  characterId,
  rollable,
}: {
  spell: CharacterSpell
  slots: SpellSlotControls
  characterId?: string | null
  rollable: boolean
}) {
  const facts = spellFacts(spell)
  const roll = rollable && characterId ? spellDamageRoll(spell, characterId) : null
  const castable = Boolean(slots.onCast) && spell.level > 0

  return (
    <li className="spell-row" data-prepared={(spell.level > 0 && spell.prepared) || undefined}>
      <div className="spell-row__title">
        <span className="spell-row__name">{spell.name}</span>
        {spell.level > 0 && spell.prepared && !slots.onTogglePrepared && (
          <span className="spell-badge">Prepared</span>
        )}
        {facts.length > 0 && <p className="spell-row__facts">{facts.join(' · ')}</p>}
      </div>
      {spell.damage && (
        <div className="spell-row__roll">
          {roll ? (
            <RollButton ariaLabel={`Roll ${spell.name} damage, ${spell.damage}`} roll={roll}>
              {spell.damage}
            </RollButton>
          ) : (
            <span className="spell-row__damage">{spell.damage}</span>
          )}
        </div>
      )}
      {castable && <SpellCastControls slots={slots} spell={spell} />}
      {spell.description && (
        <details className="spell-row__more">
          <summary>Description</summary>
          <p className="sheet-text">
            <DiceText
              characterId={characterId}
              context={spell.name}
              rollable={rollable}
              text={spell.description}
            />
          </p>
        </details>
      )}
    </li>
  )
}

/** Prepare toggle and Cast control for one leveled spell (upcasting picks a higher slot). */
function SpellCastControls({ slots, spell }: { slots: SpellSlotControls; spell: CharacterSpell }) {
  const { max, onCast, onTogglePrepared, disabled = false } = slots
  const used = slots.slots.used
  const [choice, setChoice] = useState<SpellSlotLevel | null>(null)
  const reachable = slotLevels(max).filter((level) => Number(level) >= spell.level)
  const levels = castLevelsFor(max, used, spell.level)
  const level = choice && levels.includes(choice) ? choice : levels[0]

  return (
    <div className="spell-row__cast">
      {onTogglePrepared && (
        <button
          aria-label={`${spell.name} prepared`}
          aria-pressed={spell.prepared}
          className="journal-button journal-button--secondary spell-prepare"
          disabled={disabled}
          onClick={() => onTogglePrepared(spell)}
          type="button"
        >
          {spell.prepared && <PixelIcon name="check" />}
          Prepared
        </button>
      )}
      {reachable.length > 0 &&
        (level === undefined ? (
          <span className="spell-row__none">No slots left</span>
        ) : (
          <span className="spell-row__casting">
            {levels.length > 1 && (
              <select
                aria-label={`Slot level for ${spell.name}`}
                className="journal-input spell-row__level"
                disabled={disabled}
                onChange={(event) => setChoice(event.target.value as SpellSlotLevel)}
                value={level}
              >
                {levels.map((option) => (
                  <option key={option} value={option}>
                    {ordinal(Number(option))} ({slotsLeft(max, used, option)} left)
                  </option>
                ))}
              </select>
            )}
            <button
              aria-label={`Cast ${spell.name} with a ${ordinal(Number(level))} level slot`}
              className="journal-button spell-row__cast-button"
              disabled={disabled}
              onClick={() => onCast?.(level, spell.name)}
              type="button"
            >
              <PixelIcon name="star" />
              Cast
              {levels.length === 1 &&
                Number(level) !== spell.level &&
                ` at ${ordinal(Number(level))}`}
            </button>
          </span>
        ))}
    </div>
  )
}
