import { useState } from 'react'
import type { CharacterSpell } from './characterTypes'
import { limits } from './characterValidation'
import { newSpell, spellLevelLabel } from './spellEntries'

const levels = Array.from({ length: limits.spellLevelMax + 1 }, (_, level) => level)

const textFields = [
  ['school', 'School', limits.spellSchool],
  ['casting_time', 'Casting time', limits.spellCastingTime],
  ['range', 'Range', limits.spellRange],
  ['components', 'Components', limits.spellComponents],
  ['duration', 'Duration', limits.spellDuration],
  ['damage', 'Damage or healing dice', limits.spellDamage],
] as const

/**
 * Adds, edits, and removes the structured spells. A quick add takes a name and a level; the
 * rest of a spell's fields open under its row. Edits go up through `onChange`, saved with the sheet.
 */
export function SpellEntriesEditor({
  spells,
  onChange,
  disabled,
}: {
  spells: readonly CharacterSpell[]
  onChange: (spells: CharacterSpell[]) => void
  disabled: boolean
}) {
  const [name, setName] = useState('')
  const [level, setLevel] = useState(0)
  const full = spells.length >= limits.spells

  function add() {
    if (name.trim() === '' || full) return
    onChange([...spells, newSpell(name, level)])
    setName('')
  }

  const change = (id: string, patch: Partial<CharacterSpell>) =>
    onChange(spells.map((spell) => (spell.id === id ? { ...spell, ...patch } : spell)))

  return (
    <fieldset className="spell-editor">
      <legend>Spell list</legend>
      <form
        aria-label="Add a spell"
        className="spell-editor__add"
        onSubmit={(event) => {
          event.preventDefault()
          add()
        }}
      >
        <input
          aria-label="New spell name"
          className="journal-input"
          disabled={disabled || full}
          maxLength={limits.spellName}
          onChange={(event) => setName(event.target.value)}
          placeholder="Spell name"
          value={name}
        />
        <select
          aria-label="New spell level"
          className="journal-input"
          disabled={disabled || full}
          onChange={(event) => setLevel(Number(event.target.value))}
          value={level}
        >
          {levels.map((option) => (
            <option key={option} value={option}>
              {option === 0 ? 'Cantrip' : spellLevelLabel(option)}
            </option>
          ))}
        </select>
        <button
          className="journal-button journal-button--secondary"
          disabled={disabled || full || name.trim() === ''}
          type="submit"
        >
          Add spell
        </button>
      </form>
      {full && <p className="sheet-hint">A sheet holds up to {limits.spells} spells.</p>}

      {spells.length === 0 ? (
        <p className="sheet-empty">No spells added yet.</p>
      ) : (
        <ul className="spell-editor__list">
          {spells.map((spell) => (
            <li key={spell.id}>
              <details>
                <summary>
                  <span className="spell-group__name">{spell.name || 'Unnamed spell'}</span>
                  <span className="spell-editor__level">
                    {spell.level === 0 ? 'Cantrip' : spellLevelLabel(spell.level)}
                  </span>
                </summary>
                <div className="spell-editor__fields">
                  <label className="journal-field">
                    Name
                    <input
                      className="journal-input"
                      disabled={disabled}
                      maxLength={limits.spellName}
                      onChange={(event) => change(spell.id, { name: event.target.value })}
                      value={spell.name}
                    />
                  </label>
                  <label className="journal-field">
                    Level
                    <select
                      className="journal-input"
                      disabled={disabled}
                      onChange={(event) => change(spell.id, { level: Number(event.target.value) })}
                      value={spell.level}
                    >
                      {levels.map((option) => (
                        <option key={option} value={option}>
                          {option === 0 ? 'Cantrip' : spellLevelLabel(option)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {textFields.map(([field, label, max]) => (
                    <label className="journal-field" key={field}>
                      {label}
                      <input
                        className="journal-input"
                        disabled={disabled}
                        maxLength={max}
                        onChange={(event) => change(spell.id, { [field]: event.target.value })}
                        value={spell[field]}
                      />
                    </label>
                  ))}
                  <label className="journal-field spell-editor__wide">
                    Description
                    <textarea
                      className="journal-input"
                      disabled={disabled}
                      maxLength={limits.spellDescription}
                      onChange={(event) => change(spell.id, { description: event.target.value })}
                      rows={4}
                      value={spell.description}
                    />
                  </label>
                  <label className="spell-editor__check">
                    <input
                      checked={spell.concentration}
                      disabled={disabled}
                      onChange={(event) =>
                        change(spell.id, { concentration: event.target.checked })
                      }
                      type="checkbox"
                    />
                    Concentration
                  </label>
                  <label className="spell-editor__check">
                    <input
                      checked={spell.ritual}
                      disabled={disabled}
                      onChange={(event) => change(spell.id, { ritual: event.target.checked })}
                      type="checkbox"
                    />
                    Ritual
                  </label>
                  {spell.level > 0 && (
                    <label className="spell-editor__check">
                      <input
                        checked={spell.prepared}
                        disabled={disabled}
                        onChange={(event) => change(spell.id, { prepared: event.target.checked })}
                        type="checkbox"
                      />
                      Prepared
                    </label>
                  )}
                  <button
                    aria-label={`Remove ${spell.name || 'spell'}`}
                    className="journal-button journal-button--danger"
                    disabled={disabled}
                    onClick={() => onChange(spells.filter((existing) => existing.id !== spell.id))}
                    type="button"
                  >
                    Remove
                  </button>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  )
}
