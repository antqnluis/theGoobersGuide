import { useQuery } from '@tanstack/react-query'
import { characterSheetOptions } from '../../characters/characterQueries'
import { initiativeRoll } from '../../characters/characterRolls'
import {
  formatModifier,
  initiativeBonus,
  passivePerception,
} from '../../characters/characterSheetRules'
import type { CharacterSummary } from '../../characters/characterTypes'
import { PixelIcon } from '../../characters/PixelIcon'
import { levelName, ordinal, slotLevels, slotsLeft } from '../../characters/spellSlots'
import { RollButton } from '../../dice/RollButton'
import { conditionLabels, hitPoints } from './partyMuster'
import './party.css'

const whole = new Intl.NumberFormat()
/** Past this many slots at one level, the pips give way to a count. */
const maxPips = 9
const figure = (value: number | null) => (value === null ? '—' : whole.format(value))

/**
 * How one adventurer on the bedrolls is holding up: hit points against their maximum, the
 * numbers asked for every turn, and the spell slots they have left. Read-only; the player's own
 * initiative rolls from here, as it does on their sheet. Updates live with the sheet.
 */
export function BedrollVitals({
  character,
  userId,
}: {
  character: CharacterSummary
  userId: string
}) {
  const query = useQuery(characterSheetOptions(character.id, userId))

  if (query.isPending) {
    return (
      // Quiet: the party summary's one status line announces the reading, not every row.
      <p className="bedroll-vitals bedroll-vitals--quiet">
        Reading {character.name}&rsquo;s sheet…
      </p>
    )
  }
  if (query.isError) {
    return (
      <p className="bedroll-vitals bedroll-vitals--quiet">
        {character.name}&rsquo;s vitals could not be loaded.{' '}
        <button className="campaign-text-button" onClick={() => query.refetch()} type="button">
          Try again
        </button>
      </p>
    )
  }
  const sheet = query.data
  if (!sheet) {
    return <p className="bedroll-vitals bedroll-vitals--quiet">This sheet is no longer shared.</p>
  }

  const body = sheet.sheet
  const hp = hitPoints(sheet)
  const initiative = formatModifier(initiativeBonus(body))
  const levels = slotLevels(body.spell_slots)
  const own = character.owner_id === userId

  return (
    <div className="bedroll-vitals" data-condition={hp.condition}>
      <div className="bedroll-hp">
        <p className="bedroll-hp__line">
          <PixelIcon name="heart" />
          <span className="visually-hidden">Hit points: </span>
          <strong>{figure(hp.current)}</strong>
          <span className="bedroll-hp__max">
            <span aria-hidden="true"> / </span>
            <span className="visually-hidden"> of </span>
            {figure(hp.max)}
          </span>
          {hp.temp > 0 && <span className="bedroll-hp__temp">+{whole.format(hp.temp)} temp</span>}
        </p>
        {/* The bar and the condition share a line, so every bedroll's hit points are two lines. */}
        <div className="bedroll-hp__gauge">
          <div aria-hidden="true" className="bedroll-hp__bar">
            {hp.ratio !== null && <span style={{ width: `${hp.ratio * 100}%` }} />}
          </div>
          <span className="bedroll-hp__condition">{conditionLabels[hp.condition]}</span>
        </div>
      </div>

      <dl className="bedroll-stats">
        <div>
          <dt>Armor</dt>
          <dd>{figure(sheet.armor_class)}</dd>
        </div>
        <div>
          <dt>Initiative</dt>
          <dd>
            {own ? (
              <RollButton
                ariaLabel={`Roll initiative for ${character.name}, ${initiative}`}
                roll={initiativeRoll(body, character.id)}
                variant="chip"
              >
                {initiative}
              </RollButton>
            ) : (
              initiative
            )}
          </dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd>{sheet.speed === null ? '—' : `${whole.format(sheet.speed)} ft.`}</dd>
        </div>
        <div>
          <dt>Perception</dt>
          <dd>
            <span className="visually-hidden">passive </span>
            {passivePerception(body, character.level)}
          </dd>
        </div>
      </dl>

      {levels.length > 0 && (
        <div className="bedroll-slots">
          <span className="bedroll-slots__label">Slots</span>
          <ul>
            {levels.map((level) => {
              const max = body.spell_slots[level] ?? 0
              const left = slotsLeft(body.spell_slots, sheet.spell_slots_used, level)
              return (
                <li key={level}>
                  <span aria-hidden="true" className="bedroll-slots__level">
                    {ordinal(Number(level))}
                  </span>
                  {max <= maxPips ? (
                    <span aria-hidden="true" className="bedroll-slots__pips">
                      {Array.from({ length: max }, (_, index) => (
                        <i data-spent={index >= left || undefined} key={index} />
                      ))}
                    </span>
                  ) : (
                    <span aria-hidden="true" className="bedroll-slots__count">
                      {whole.format(left)}/{whole.format(max)}
                    </span>
                  )}
                  <span className="visually-hidden">
                    {levelName(level)}: {left} of {max} left
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
