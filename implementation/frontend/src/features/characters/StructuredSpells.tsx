import { DiceText } from '../dice/TextWithDice'
import { RollButton } from '../dice/RollButton'
import type { CharacterSpell } from './characterTypes'
import { groupSpells, spellDamageRoll, spellFacts, spellLevelLabel } from './spellEntries'

/**
 * The structured spells, a card per level (cantrips first) with each spell's facts, its damage
 * dice as a roll button, and its description folded under it.
 */
export function StructuredSpells({
  spells,
  characterId,
  rollable = true,
}: {
  spells: readonly CharacterSpell[]
  characterId?: string | null
  /** False on another player's sheet: dice stay plain text. */
  rollable?: boolean
}) {
  if (spells.length === 0) return null
  return (
    <div className="spell-book spell-book--entries">
      {groupSpells(spells).map((group) => (
        <section
          aria-label={spellLevelLabel(group.level)}
          className="spell-group"
          data-cantrip={group.level === 0 || undefined}
          key={group.level}
        >
          <header className="spell-group__head">
            <span aria-hidden="true" className="spell-group__mark">
              {group.level === 0 ? 'C' : group.level}
            </span>
            <h4>{spellLevelLabel(group.level)}</h4>
            <span className="spell-group__count">
              {group.spells.length} {group.spells.length === 1 ? 'spell' : 'spells'}
            </span>
          </header>
          <ul className="spell-group__list">
            {group.spells.map((spell) => {
              const facts = spellFacts(spell)
              const roll = rollable && characterId ? spellDamageRoll(spell, characterId) : null
              return (
                <li className="spell-entry" key={spell.id}>
                  <div className="spell-entry__head">
                    <span className="spell-group__name">{spell.name}</span>
                    {spell.damage &&
                      (roll ? (
                        <RollButton
                          ariaLabel={`Roll ${spell.name} damage, ${spell.damage}`}
                          roll={roll}
                        >
                          {spell.damage}
                        </RollButton>
                      ) : (
                        <span className="spell-entry__damage">{spell.damage}</span>
                      ))}
                  </div>
                  {facts.length > 0 && <p className="spell-entry__facts">{facts.join(' · ')}</p>}
                  {spell.description && (
                    <details className="spell-entry__more">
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
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
