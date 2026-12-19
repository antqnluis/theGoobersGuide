import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { characterItemsOptions } from './characterQueries'
import type { CharacterItem, CharacterItemValues } from './characterTypes'
import {
  attunedCount,
  attunementLimit,
  attunementWarning,
  carriedWeight,
  formatWeight,
  sortItems,
} from './inventoryRules'
import { ItemForm } from './ItemForm'
import type { useCharacterActions } from './useCharacterActions'
import { DiceText } from '../dice/TextWithDice'
import { PixelIcon } from './PixelIcon'
import { isNotable, rarityLabels } from './itemRarity'

export type InventoryActions = Pick<
  ReturnType<typeof useCharacterActions>,
  | 'addItem'
  | 'editItem'
  | 'changeItemFlag'
  | 'changeItemQuantity'
  | 'removeItem'
  | 'pendingAction'
  | 'pendingCharacterId'
  | 'pendingItemId'
>

type Editing = { type: 'add' } | { type: 'edit'; id: string }

/** From this many items, a search field helps find one. */
const searchFrom = 6

/**
 * A character's items, as a pack ledger: what is carried at a glance (count, load, attunement),
 * then the equipped items and the rest of the pack. Owners add, edit, equip, count, and remove;
 * everyone else only reads.
 */
export function CharacterInventory({
  actions,
  capacity,
  characterId,
  characterName,
  onFormDirtyChange,
  onNotice,
  userId,
}: {
  /** Present only for the owner; without it the list is read-only. */
  actions?: InventoryActions
  /** Carrying capacity in pounds, shown beside the carried weight. */
  capacity: number
  characterId: string
  characterName: string
  /** Reports whether an open item form holds unsaved input. */
  onFormDirtyChange?: (dirty: boolean) => void
  onNotice?: (notice: string) => void
  userId: string
}) {
  const query = useQuery(characterItemsOptions(characterId, userId))
  const [editing, setEditing] = useState<Editing | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const listId = useId()
  const addRef = useRef<HTMLButtonElement>(null)
  // Bumped when focus should return to "Add item" once it is back on screen.
  const [refocusAdd, setRefocusAdd] = useState(0)
  useEffect(() => {
    if (refocusAdd > 0) addRef.current?.focus()
  }, [refocusAdd])

  if (query.isPending) {
    return (
      <p className="journal-status" role="status">
        Loading inventory…
      </p>
    )
  }
  if (query.isError) {
    return (
      <div className="journal-status journal-status--error" role="alert">
        <p>The inventory could not be loaded.</p>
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

  const items = sortItems(query.data)
  const owner = Boolean(actions)
  const weight = carriedWeight(items)
  const over = weight > capacity
  const attuned = attunedCount(items)
  const warning = attunementWarning(items)
  const pendingHere = actions?.pendingCharacterId === characterId
  const addPending = pendingHere && actions?.pendingAction === 'item-add'

  const search = filter.trim().toLocaleLowerCase()
  const shown = search
    ? items.filter((item) => item.name.toLocaleLowerCase().includes(search))
    : items
  const equipped = shown.filter((item) => item.equipped)
  const pack = shown.filter((item) => !item.equipped)
  // Name the two groups only when there are two to tell apart.
  const grouped = equipped.length > 0 && pack.length > 0

  async function add(values: CharacterItemValues) {
    if (!actions) return false
    const ok = await actions.addItem(characterId, values)
    if (ok) {
      setEditing(null)
      onNotice?.(`Added ${values.name}.`)
      setRefocusAdd((count) => count + 1)
    }
    return ok
  }

  const rowFor = (item: CharacterItem) => (
    <InventoryRow
      actions={actions}
      characterId={characterId}
      characterName={characterName}
      editing={editing?.type === 'edit' && editing.id === item.id}
      item={item}
      key={item.id}
      onEdit={(open) => {
        setRemoving(null)
        setEditing(open ? { type: 'edit', id: item.id } : null)
      }}
      onFormDirtyChange={onFormDirtyChange}
      onNotice={onNotice}
      onRemoving={(open) => setRemoving(open ? item.id : null)}
      removing={removing === item.id}
      addFocus={() => setRefocusAdd((count) => count + 1)}
    />
  )

  const group = (key: string, title: string, entries: CharacterItem[]) =>
    entries.length > 0 && (
      <div className="inventory-group" key={key}>
        {grouped && (
          <h4 className="inventory-group__title" id={`${listId}-${key}`}>
            {title}
            <span className="inventory-group__count">{entries.length}</span>
          </h4>
        )}
        <ul aria-labelledby={grouped ? `${listId}-${key}` : undefined} className="inventory-list">
          {entries.map(rowFor)}
        </ul>
      </div>
    )

  return (
    <div className="inventory">
      <dl className="inventory-stats">
        <div className="inventory-stat">
          <dt>Items</dt>
          <dd>
            <strong className="inventory-stat__value">{items.length}</strong>
          </dd>
        </div>
        <div className="inventory-stat inventory-stat--load" data-over={over || undefined}>
          <dt>Load</dt>
          <dd>
            <strong className="inventory-stat__value">{formatWeight(weight)}</strong>{' '}
            <span className="inventory-stat__of">of {formatWeight(capacity)}</span>
            <span aria-hidden="true" className="inventory-meter">
              <span
                className="inventory-meter__fill"
                style={{ width: `${capacity > 0 ? Math.min(100, (weight / capacity) * 100) : 0}%` }}
              />
            </span>
            {over && <span className="inventory-stat__note">Over capacity</span>}
          </dd>
        </div>
        <div
          className="inventory-stat inventory-stat--attuned"
          data-over={attuned > attunementLimit || undefined}
        >
          <dt>Attuned</dt>
          <dd>
            <strong className="inventory-stat__value">
              {attuned} of {attunementLimit}
            </strong>
            <span aria-hidden="true" className="inventory-slots">
              {Array.from({ length: Math.max(attunementLimit, attuned) }, (_, index) => (
                <span
                  className="inventory-slots__slot"
                  data-filled={index < attuned || undefined}
                  data-extra={index >= attunementLimit || undefined}
                  key={index}
                >
                  <PixelIcon name="gem" scale={2} />
                </span>
              ))}
            </span>
          </dd>
        </div>
      </dl>
      {warning && (
        <p className="inventory__warning" role="status">
          {warning}
        </p>
      )}

      {(items.length >= searchFrom || owner) && (
        <div className="inventory__toolbar">
          {items.length >= searchFrom && (
            <div className="inventory__search">
              <label className="visually-hidden" htmlFor={`${listId}-search`}>
                Find an item
              </label>
              <input
                className="journal-input"
                id={`${listId}-search`}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Find an item…"
                type="search"
                value={filter}
              />
            </div>
          )}
          {owner && editing?.type !== 'add' && (
            <button
              className="journal-button inventory__add"
              onClick={() => {
                setRemoving(null)
                setEditing({ type: 'add' })
              }}
              ref={addRef}
              type="button"
            >
              Add item
            </button>
          )}
        </div>
      )}

      {owner && editing?.type === 'add' && (
        <div className="inventory__adding">
          <ItemForm
            characterId={characterId}
            isPending={addPending}
            mode="add"
            onCancel={() => {
              setEditing(null)
              setRefocusAdd((count) => count + 1)
            }}
            onDirtyChange={onFormDirtyChange}
            onSubmit={add}
          />
        </div>
      )}

      {items.length === 0 ? (
        <p className="sheet-empty">No items yet.</p>
      ) : shown.length === 0 ? (
        <p className="sheet-empty" role="status">
          No items match &ldquo;{filter.trim()}&rdquo;.
        </p>
      ) : (
        <>
          {group('equipped', 'Equipped', equipped)}
          {group('pack', 'In the pack', pack)}
        </>
      )}
    </div>
  )
}

function InventoryRow({
  actions,
  addFocus,
  characterId,
  characterName,
  editing,
  item,
  onEdit,
  onFormDirtyChange,
  onNotice,
  onRemoving,
  removing,
}: {
  actions?: InventoryActions
  addFocus: () => void
  characterId: string
  characterName: string
  editing: boolean
  item: CharacterItem
  onEdit: (open: boolean) => void
  onFormDirtyChange?: (dirty: boolean) => void
  onNotice?: (notice: string) => void
  onRemoving: (open: boolean) => void
  removing: boolean
}) {
  const editRef = useRef<HTMLButtonElement>(null)
  const removeRef = useRef<HTMLButtonElement>(null)
  const pending = actions?.pendingCharacterId === characterId && actions.pendingItemId === item.id
  const pendingAction = pending ? actions?.pendingAction : null
  // Quantity taps may repeat while one is saving; everything else waits for the save.
  const quantityLocked = pending && pendingAction !== 'item-quantity'
  const locked = pending

  // Focus returns to the control that opened a form or a confirmation once it closes.
  const wasEditing = useRef(false)
  const wasRemoving = useRef(false)
  useEffect(() => {
    if (wasEditing.current && !editing) editRef.current?.focus()
    wasEditing.current = editing
  }, [editing])
  useEffect(() => {
    if (wasRemoving.current && !removing) removeRef.current?.focus()
    wasRemoving.current = removing
  }, [removing])

  if (editing && actions) {
    return (
      <li className="inventory-item inventory-item--editing">
        <ItemForm
          characterId={characterId}
          // A refetch after a conflict brings the latest version, so the form starts over.
          initial={item}
          isPending={pendingAction === 'item-edit'}
          key={item.updated_at}
          mode="edit"
          onCancel={() => onEdit(false)}
          onDirtyChange={onFormDirtyChange}
          onSubmit={async (values) => {
            const ok = await actions.editItem(characterId, item, values)
            if (ok) {
              onEdit(false)
              onNotice?.(`Saved ${values.name}.`)
            }
            return ok
          }}
        />
      </li>
    )
  }

  const total = item.weight !== null && item.quantity > 1 ? item.weight * item.quantity : null

  return (
    <li
      className="inventory-item"
      data-equipped={item.equipped || undefined}
      data-rarity={isNotable(item.rarity) ? item.rarity : undefined}
    >
      <div className="inventory-item__main">
        <div className="inventory-item__head">
          <strong className="inventory-item__name">{item.name}</strong>
          <ul className="journal-chips inventory-item__badges">
            {isNotable(item.rarity) && (
              <li className="journal-chip journal-chip--rarity" data-rarity={item.rarity}>
                <PixelIcon name="gem" scale={1} />
                {rarityLabels[item.rarity]}
              </li>
            )}
            {/* The owner's toggles show these; a reader sees them as words. */}
            {!actions && item.equipped && (
              <li className="journal-chip journal-chip--active">Equipped</li>
            )}
            {!actions && item.attuned && (
              <li className="journal-chip journal-chip--party">Attuned</li>
            )}
            {actions && item.crafting_item_id && (
              <li className="journal-chip" title="Counts toward the Maker’s Visions">
                Catalogue
              </li>
            )}
          </ul>
        </div>
        {(!actions || item.weight !== null) && (
          <p className="inventory-item__meta">
            {!actions && <span>Quantity {item.quantity.toLocaleString('en-US')}</span>}
            {item.weight !== null && <span>{formatWeight(item.weight)} each</span>}
            {total !== null && <span>{formatWeight(total)} in all</span>}
          </p>
        )}
      </div>

      {actions && !removing && (
        <div className="inventory-item__controls">
          <div className="inventory-item__count" role="group" aria-label={`${item.name} quantity`}>
            <button
              aria-label={`Use one ${item.name}`}
              className="inventory-item__step"
              disabled={quantityLocked || item.quantity <= 0}
              onClick={() => void actions.changeItemQuantity(characterId, item.id, -1)}
              type="button"
            >
              −
            </button>
            <output aria-live="polite">
              <span className="visually-hidden">Quantity </span>
              {item.quantity.toLocaleString('en-US')}
            </output>
            <button
              aria-label={`Add one ${item.name}`}
              className="inventory-item__step"
              disabled={quantityLocked || item.quantity >= 9999}
              onClick={() => void actions.changeItemQuantity(characterId, item.id, 1)}
              type="button"
            >
              +
            </button>
          </div>
          <button
            aria-label={`Equip ${item.name}`}
            aria-pressed={item.equipped}
            className="inventory-toggle"
            disabled={locked}
            onClick={() =>
              void actions.changeItemFlag(characterId, item.id, 'equipped', !item.equipped)
            }
            type="button"
          >
            <PixelIcon name={item.equipped ? 'check' : 'sword'} scale={2} />
            Equip
          </button>
          <button
            aria-label={`Attune ${item.name}`}
            aria-pressed={item.attuned}
            className="inventory-toggle"
            disabled={locked}
            onClick={() =>
              void actions.changeItemFlag(characterId, item.id, 'attuned', !item.attuned)
            }
            type="button"
          >
            <PixelIcon name={item.attuned ? 'check' : 'gem'} scale={2} />
            Attune
          </button>
          <span className="inventory-item__tools">
            <button
              aria-label={`Edit ${item.name}`}
              className="inventory-icon-button"
              disabled={locked}
              onClick={() => onEdit(true)}
              ref={editRef}
              title="Edit"
              type="button"
            >
              <PixelIcon name="quill" scale={2} />
            </button>
            <button
              aria-label={`Remove ${item.name}`}
              className="inventory-icon-button inventory-icon-button--danger"
              disabled={locked}
              onClick={() => onRemoving(true)}
              ref={removeRef}
              title="Remove"
              type="button"
            >
              <PixelIcon name="cross" scale={2} />
            </button>
          </span>
        </div>
      )}

      {item.description && (
        <details className="inventory-item__details">
          <summary>Description</summary>
          <p className="sheet-text">
            <DiceText context={item.name} rollable={Boolean(actions)} text={item.description} />
          </p>
        </details>
      )}

      {actions && removing && (
        <div aria-label={`Confirm removing ${item.name}`} className="journal-confirm" role="group">
          <p>
            Remove <strong>{item.name}</strong> from {characterName}&rsquo;s inventory?
          </p>
          <div className="journal-actions">
            <button
              aria-busy={pendingAction === 'item-delete' || undefined}
              autoFocus
              className="journal-button journal-button--solid-danger"
              disabled={pending}
              onClick={async () => {
                if (await actions.removeItem(characterId, item.id)) {
                  onNotice?.(`Removed ${item.name}.`)
                  onRemoving(false)
                  addFocus()
                }
              }}
              type="button"
            >
              {pendingAction === 'item-delete' ? 'Removing…' : 'Yes, remove item'}
            </button>
            <button
              className="journal-button journal-button--ghost"
              disabled={pending}
              onClick={() => onRemoving(false)}
              type="button"
            >
              Keep item
            </button>
          </div>
        </div>
      )}
    </li>
  )
}
