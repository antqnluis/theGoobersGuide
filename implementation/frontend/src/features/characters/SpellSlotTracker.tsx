import type { SpellSlotLevel, SpellSlots } from './characterTypes'
import { PixelIcon } from './PixelIcon'
import {
  giveBackSlot,
  levelName,
  slotsLeft,
  slotsSpent,
  spentLabels,
  type SlotState,
} from './spellSlots'

/** The slot to highlight just after a cast: its level and its place among the spent-slot labels. */
export type FreshSlot = { level: SpellSlotLevel; at: number }

type SlotProps = {
  level: SpellSlotLevel
  max: SpellSlots
  slots: SlotState
  /** Spends a slot at the level, naming the spell cast into it when given. */
  onCast?: (level: SpellSlotLevel, name?: string) => void
  /** Saves a slot given back. */
  onChange?: (next: SlotState) => void
  fresh?: FreshSlot | null
  disabled?: boolean
}

/**
 * One level's slots: a pip each (struck through once spent), how many are left, and for the
 * owner (with `onCast` and `onChange`) Spend and Restore. Without them it only reads.
 */
export function SlotMeter({
  level,
  max,
  slots,
  onCast,
  onChange,
  fresh = null,
  disabled = false,
}: SlotProps) {
  const total = max[level] ?? 0
  const spent = slotsSpent(max, slots.used, level)
  const left = slotsLeft(max, slots.used, level)
  const owner = Boolean(onCast && onChange)

  return (
    <div className="slot-meter">
      <span aria-hidden="true" className="slot-meter__pips">
        {Array.from({ length: total }, (_, at) => (
          <span
            className="slot-meter__pip"
            data-fresh={(fresh?.level === level && at === spent - 1) || undefined}
            data-spent={at < spent || undefined}
            key={at}
          />
        ))}
      </span>
      <span className="slot-meter__count">
        {left === 0 ? `All ${total} used` : `${left} of ${total} left`}
      </span>
      {owner && (
        <span className="slot-meter__buttons">
          <button
            aria-label={`Spend a ${levelName(level)} slot without naming a spell`}
            className="journal-button journal-button--secondary"
            disabled={disabled || left === 0}
            onClick={() => onCast?.(level)}
            type="button"
          >
            Spend
          </button>
          <button
            aria-label={`Restore a ${levelName(level)} slot`}
            className="journal-button journal-button--ghost"
            disabled={disabled || spent === 0}
            onClick={() => onChange?.(giveBackSlot(max, slots, level))}
            type="button"
          >
            Restore
          </button>
        </span>
      )}
    </div>
  )
}

/** What each spent slot at a level went to: a spell's name, or "Used". The owner can give one back. */
export function SpentSlots({
  level,
  max,
  slots,
  onCast,
  onChange,
  fresh = null,
  disabled = false,
}: SlotProps) {
  const labels = spentLabels(max, slots, level)
  if (labels.length === 0) return null
  const owner = Boolean(onCast && onChange)

  return (
    <ul aria-label={`Spent ${levelName(level)} slots`} className="slot-chips">
      {labels.map((label, at) => (
        <li
          className="slot-chip"
          data-fresh={(fresh?.level === level && fresh.at === at) || undefined}
          data-named={label.named || undefined}
          key={`${at}-${label.name}`}
        >
          <span className="slot-chip__name">{label.name}</span>
          {owner && (
            <button
              aria-label={`Give back the ${levelName(level)} slot used for ${label.named ? label.name : 'an unnamed spell'}`}
              className="slot-chip__undo"
              disabled={disabled}
              onClick={() => onChange?.(giveBackSlot(max, slots, level, at))}
              type="button"
            >
              <PixelIcon name="cross" scale={1} />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
