import type { SpellSlots } from './characterTypes'
import {
  anySpent,
  levelName,
  restoreSlot,
  slotLevels,
  slotsLeft,
  slotsSpent,
  spendSlot,
} from './spellSlots'

/**
 * The slots at each spell level, with how many are left. With `onChange` the owner can spend
 * and get slots back, or take a long rest; without it (another player's sheet) it only reads.
 */
export function SpellSlotTracker({
  max,
  used,
  onChange,
  disabled = false,
}: {
  max: SpellSlots
  used: SpellSlots
  onChange?: (used: SpellSlots) => void
  disabled?: boolean
}) {
  const levels = slotLevels(max)
  if (levels.length === 0) return null

  return (
    <section aria-label="Spell slots" className="slot-tracker">
      <ul className="slot-tracker__levels">
        {levels.map((level) => {
          const total = max[level] ?? 0
          const spent = slotsSpent(max, used, level)
          const left = slotsLeft(max, used, level)
          return (
            <li className="slot-tracker__level" key={level}>
              <span className="slot-tracker__name">{levelName(level)}</span>
              <span aria-hidden="true" className="slot-tracker__pips">
                {Array.from({ length: total }, (_, at) => (
                  <span
                    className="slot-tracker__pip"
                    data-spent={at < spent || undefined}
                    key={at}
                  />
                ))}
              </span>
              <span className="slot-tracker__count">
                {left} of {total} left
              </span>
              {onChange && (
                <span className="slot-tracker__buttons">
                  <button
                    aria-label={`Spend a ${levelName(level)} slot`}
                    className="journal-button journal-button--secondary"
                    disabled={disabled || left === 0}
                    onClick={() => onChange(spendSlot(max, used, level))}
                    type="button"
                  >
                    Spend
                  </button>
                  <button
                    aria-label={`Restore a ${levelName(level)} slot`}
                    className="journal-button journal-button--ghost"
                    disabled={disabled || spent === 0}
                    onClick={() => onChange(restoreSlot(max, used, level))}
                    type="button"
                  >
                    Restore
                  </button>
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {onChange && (
        <button
          className="journal-button journal-button--secondary slot-tracker__rest"
          disabled={disabled || !anySpent(max, used)}
          onClick={() => onChange({})}
          type="button"
        >
          Long rest: restore all slots
        </button>
      )}
    </section>
  )
}
