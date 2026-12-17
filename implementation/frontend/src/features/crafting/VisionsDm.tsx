import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { PixelIcon } from '../characters/PixelIcon'
import { craftingLimits } from './craftingPack'
import { craftingPackPrompt } from './craftingPackPrompt'
import {
  campaignLibrariesOptions,
  lastRestOptions,
  libraryImportsOptions,
  librariesOptions,
} from './craftingQueries'
import { previewLibraryDelete } from './craftingService'
import type { CraftingLibrary, LibraryDeletePreview, PackImport } from './craftingTypes'
import { LibraryBrowser } from './LibraryBrowser'
import { PackImportDialog } from './PackImportDialog'
import {
  describeImport,
  describeLibrary,
  describeRest,
  formatRestTime,
  plural,
} from './craftingText'
import { useCraftingActions, type CraftingActions } from './useCraftingActions'
import './crafting.css'

function describePackImport(entry: PackImport) {
  const parts = [
    entry.items_added + entry.items_updated > 0 &&
      `${plural(entry.items_added, 'item')} added, ${entry.items_updated} updated`,
    entry.recipes_added + entry.recipes_updated > 0 &&
      `${plural(entry.recipes_added, 'recipe')} added, ${entry.recipes_updated} updated`,
    entry.items_removed + entry.recipes_removed > 0 &&
      `${plural(entry.items_removed, 'item')} and ${plural(entry.recipes_removed, 'recipe')} removed`,
  ].filter(Boolean)
  return parts.join('; ') || 'No changes'
}

/**
 * Calling a long rest (plan §4): every active character gets new visions from what they carry
 * now. The DM sees when the party last rested and how many characters it reached, and nothing
 * about any character's visions or inventory (C6). It is the one thing done mid-session, so it
 * sits at the top of the page as a leather strip, above the libraries and the browser alike.
 */
function LongRest({
  campaignId,
  userId,
  enabled,
  actions,
  onNotice,
}: {
  campaignId: string
  userId: string
  enabled: boolean
  actions: CraftingActions
  onNotice: (message: string) => void
}) {
  const last = useQuery(lastRestOptions(campaignId, userId, enabled))
  const [asking, setAsking] = useState(false)
  const callButton = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLDivElement>(null)
  // Set when the confirmation closes, so focus goes back to the button that opened it.
  const returnFocus = useRef(false)

  useEffect(() => {
    if (asking) confirm.current?.focus()
    else if (returnFocus.current) callButton.current?.focus()
    returnFocus.current = false
  }, [asking])

  async function call() {
    const result = await actions.callRest(campaignId)
    if (result) {
      onNotice(describeRest(result))
      returnFocus.current = true
      setAsking(false)
    }
  }

  return (
    <section aria-labelledby="visions-long-rest" className="crafting-restbar">
      <div className="crafting-restbar__text">
        <h3 className="crafting-restbar__title" id="visions-long-rest">
          <PixelIcon name="flame" />
          Long rest
        </h3>
        <p className="crafting-restbar__status">
          {last.isSuccess &&
            (last.data
              ? `The party last rested ${formatRestTime(last.data.called_at)}, reaching ${plural(last.data.character_count, 'character')}.`
              : 'The party has not rested yet.')}
          {last.isError && 'The last rest could not be read.'}
          {last.isPending && 'Checking the last rest…'}
        </p>
      </div>
      {!asking ? (
        <button
          className="journal-button journal-button--secondary"
          disabled={actions.isPending}
          onClick={() => {
            actions.clearError()
            setAsking(true)
          }}
          ref={callButton}
          type="button"
        >
          Call a long rest
        </button>
      ) : (
        <div
          aria-label="Confirm long rest"
          className="crafting-restbar__confirm"
          ref={confirm}
          role="group"
          tabIndex={-1}
        >
          <p>
            <strong>Call a long rest?</strong> Every active character receives new visions from the
            materials they carry now, and every player is told at once. You won’t see what anyone
            receives. A rest can’t be called again for 30 seconds.
          </p>
          <div className="journal-actions">
            <button
              aria-busy={actions.isPending || undefined}
              className="journal-button journal-button--secondary"
              disabled={actions.isPending}
              onClick={() => void call()}
              type="button"
            >
              {actions.isPending ? 'Resting…' : 'Call the rest'}
            </button>
            <button
              className="journal-button journal-button--ghost"
              disabled={actions.isPending}
              onClick={() => {
                returnFocus.current = true
                setAsking(false)
              }}
              type="button"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function ImportHistory({ libraryId, userId }: { libraryId: string; userId: string }) {
  const history = useQuery(libraryImportsOptions(libraryId, userId))
  if (history.isPending) {
    return (
      <p className="journal-status" role="status">
        Loading the imports…
      </p>
    )
  }
  if (history.isError) {
    return (
      <div className="journal-status journal-status--error" role="alert">
        <p>The imports could not be loaded.</p>
        <button
          className="journal-button journal-button--secondary"
          onClick={() => void history.refetch()}
          type="button"
        >
          Try again
        </button>
      </div>
    )
  }
  if (history.data.length === 0) {
    return <p className="crafting-hint">Nothing has been imported yet.</p>
  }
  return (
    <ul className="crafting-history">
      {history.data.map((entry) => (
        <li key={entry.id}>
          <strong>{entry.pack_name}</strong>
          {entry.source_label && <span> ({entry.source_label})</span>}
          <span className="crafting-hint">
            {' '}
            {new Date(entry.imported_at).toLocaleString('en-US', {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
            : {describePackImport(entry)}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The create form: a name, and an optional description. */
function LibraryForm({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
  autoFocus = false,
}: {
  initial?: { name: string; description: string }
  submitLabel: string
  pending: boolean
  onSubmit: (name: string, description: string) => Promise<boolean>
  onCancel?: () => void
  /** Puts the caret in the name when the form is opened on request. */
  autoFocus?: boolean
}) {
  const nameInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (autoFocus) nameInput.current?.focus()
  }, [autoFocus])
  const nameId = useId()
  const descriptionId = useId()
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [touched, setTouched] = useState(false)
  const trimmed = name.trim()
  // eslint-disable-next-line no-control-regex
  const nameError = /[\u0000-\u001f\u007f-\u009f]/.test(trimmed)
    ? 'That name has characters that can’t be kept.'
    : trimmed === ''
      ? 'Give the library a name.'
      : trimmed.length > craftingLimits.libraryName
        ? `Use a name of up to ${craftingLimits.libraryName} characters.`
        : null
  const descriptionError =
    description.trim().length > craftingLimits.libraryDescription
      ? `Use a description of up to ${craftingLimits.libraryDescription.toLocaleString('en-US')} characters.`
      : null

  return (
    <form
      className="crafting-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        setTouched(true)
        if (nameError || descriptionError || pending) return
        void onSubmit(trimmed, description).then((saved) => {
          if (saved && !initial) {
            setName('')
            setDescription('')
            setTouched(false)
          }
        })
      }}
    >
      <div className="journal-field">
        <label htmlFor={nameId}>Library name</label>
        <input
          aria-describedby={touched && nameError ? `${nameId}-error` : undefined}
          aria-invalid={touched && nameError ? 'true' : undefined}
          autoComplete="off"
          className="journal-input"
          disabled={pending}
          id={nameId}
          onChange={(event) => setName(event.target.value)}
          placeholder="For example, Drakkenheim crafting"
          ref={nameInput}
          value={name}
        />
        {touched && nameError && (
          <p className="journal-error" id={`${nameId}-error`}>
            {nameError}
          </p>
        )}
      </div>
      <div className="journal-field">
        <label htmlFor={descriptionId}>
          Description <span>(optional)</span>
        </label>
        <textarea
          aria-describedby={descriptionError ? `${descriptionId}-error` : undefined}
          aria-invalid={descriptionError ? 'true' : undefined}
          className="journal-input"
          disabled={pending}
          id={descriptionId}
          onChange={(event) => setDescription(event.target.value)}
          rows={2}
          value={description}
        />
        {descriptionError && (
          <p className="journal-error" id={`${descriptionId}-error`}>
            {descriptionError}
          </p>
        )}
      </div>
      <div className="journal-actions">
        <button
          aria-busy={pending || undefined}
          className="journal-button"
          disabled={pending}
          type="submit"
        >
          {submitLabel}
        </button>
        {onCancel && (
          <button
            className="journal-button journal-button--ghost"
            disabled={pending}
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

type Screen = { type: 'list' } | { type: 'browse'; libraryId: string }

/** Where focus goes once the list is back: a library's Manage or Browse button. */
type FocusTarget = { libraryId: string; control: 'manage' | 'browse' }

const controlId = (libraryId: string, control: FocusTarget['control']) =>
  `library-${libraryId}-${control}`

/**
 * The first run: no library yet. The three things a DM does, in the order they do them, with the
 * first one ready to fill in.
 */
function FirstRun({
  pending,
  onCreate,
  copyState,
  onCopyPrompt,
}: {
  pending: boolean
  onCreate: (name: string, description: string) => Promise<boolean>
  copyState: 'idle' | 'copied' | 'failed'
  onCopyPrompt: () => void
}) {
  return (
    <div className="journal-panel crafting-start">
      <p className="crafting-start__lead" role="status">
        Create a library and import a crafting pack to begin.
      </p>
      <ol className="crafting-steps">
        <li>
          <h4 className="crafting-steps__title" id="visions-new-library">
            New library
          </h4>
          <p className="crafting-hint">Name it after the book or notes it will hold.</p>
          <LibraryForm onSubmit={onCreate} pending={pending} submitLabel="Create library" />
        </li>
        <li>
          <h4 className="crafting-steps__title">Import a pack</h4>
          <p className="crafting-hint">
            Give the prompt to a writing assistant with your book pages or notes. It returns a pack
            you import into a library. The app sends nothing anywhere.
          </p>
          <div className="crafting-prompt">
            <button
              className="journal-button journal-button--secondary"
              onClick={onCopyPrompt}
              type="button"
            >
              Copy pack prompt
            </button>
            <span className="handoff-dialog__copied" role="status">
              {copyState === 'copied' && 'Copied'}
              {copyState === 'failed' && 'Couldn’t copy the prompt.'}
            </span>
          </div>
        </li>
        <li>
          <h4 className="crafting-steps__title">Turn it on</h4>
          <p className="crafting-hint">
            Tick “Use in this campaign” on the library. Visions follow at the next long rest.
          </p>
        </li>
      </ol>
    </div>
  )
}

/**
 * The DM's side of the Maker's Visions (M04 plan §6.1): calling a long rest, then the libraries
 * they own, which of them this campaign uses, importing packs, and browsing a whole library. Only
 * the campaign owner sees it. A library's items and recipes are never shown to players.
 */
export function VisionsDm({
  campaignId,
  userId,
  enabled,
  onNotice,
}: {
  campaignId: string
  userId: string
  /** Loads once the area is first opened. */
  enabled: boolean
  onNotice: (message: string) => void
}) {
  const libraries = useQuery(librariesOptions(userId, enabled))
  const links = useQuery(campaignLibrariesOptions(campaignId, userId, enabled))
  const actions = useCraftingActions(userId)
  const [screen, setScreen] = useState<Screen>({ type: 'list' })
  const [importing, setImporting] = useState<CraftingLibrary | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [manageFor, setManageFor] = useState<ReadonlySet<string>>(new Set())
  const [deleting, setDeleting] = useState<{
    library: CraftingLibrary
    preview: LibraryDeletePreview
  } | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  // Where focus goes after the next render, once the control it names is back on the page.
  const focusTarget = useRef<FocusTarget | null>(null)
  const setFocusTarget = (target: FocusTarget) => {
    focusTarget.current = target
  }

  useEffect(() => {
    const target = focusTarget.current
    if (!target) return
    const control = document.getElementById(controlId(target.libraryId, target.control))
    if (control) {
      control.focus()
      focusTarget.current = null
    }
  })

  const owned = libraries.data ?? []
  const enabledIds = new Set((links.data ?? []).map((link) => link.library_id))
  const ownedIds = new Set(owned.map((library) => library.id))
  const foreign = (links.data ?? []).filter((link) => !ownedIds.has(link.library_id))
  const pending = actions.isPending
  const status =
    libraries.isError || links.isError
      ? 'error'
      : libraries.isSuccess && links.isSuccess
        ? 'success'
        : 'pending'
  const browsing =
    screen.type === 'browse' ? owned.find((entry) => entry.id === screen.libraryId) : undefined

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(craftingPackPrompt())
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  function toggleManage(libraryId: string) {
    setManageFor((current) => {
      const next = new Set(current)
      if (next.has(libraryId)) next.delete(libraryId)
      else next.add(libraryId)
      return next
    })
  }

  async function create(name: string, description: string) {
    const created = await actions.create(name, description)
    if (created) {
      onNotice(`Created ${created.name}`)
      setCreating(false)
    }
    return Boolean(created)
  }

  async function askDelete(library: CraftingLibrary) {
    actions.clearError()
    try {
      setDeleting({ library, preview: await previewLibraryDelete(library.id) })
    } catch {
      // Nothing was deleted; the list shows the library still, and a retry is one click away.
      setDeleting(null)
      onNotice('That library couldn’t be checked. Try again.')
    }
  }

  async function confirmDelete() {
    if (!deleting) return
    const done = await actions.remove(deleting.library.id, campaignId)
    if (done) {
      onNotice(`Deleted ${deleting.library.name}`)
      setDeleting(null)
    }
  }

  return (
    <div className="visions-dm">
      <LongRest
        actions={actions}
        campaignId={campaignId}
        enabled={enabled}
        onNotice={onNotice}
        userId={userId}
      />

      {actions.error && (
        <p className="journal-alert" role="alert">
          {actions.error}
        </p>
      )}

      {browsing ? (
        <LibraryBrowser
          library={browsing}
          onBack={() => {
            setScreen({ type: 'list' })
            setFocusTarget({ libraryId: browsing.id, control: 'browse' })
          }}
          onImport={() => setImporting(browsing)}
          pending={pending}
          userId={userId}
        />
      ) : (
        <section aria-labelledby="visions-libraries" className="crafting-section">
          <div className="crafting-section__head">
            <h3 className="journal-section-title" id="visions-libraries">
              <PixelIcon name="book" />
              Libraries
            </h3>
            {status === 'success' && owned.length > 0 && (
              <button
                aria-controls="visions-new-library-form"
                aria-expanded={creating}
                className="journal-button journal-button--secondary"
                onClick={() => {
                  actions.clearError()
                  setCreating((open) => !open)
                }}
                type="button"
              >
                New library
              </button>
            )}
          </div>
          <p className="crafting-lede">
            Your libraries hold the items and recipes you bring in from books and notes. Turn one on
            for this campaign and, after each long rest, every character sees the recipes they hold
            key materials for. Players never see a library itself.
          </p>

          {status === 'pending' && (
            <p className="journal-status" role="status">
              Loading your libraries…
            </p>
          )}
          {status === 'error' && (
            <div className="journal-status journal-status--error" role="alert">
              <p>Your libraries could not be loaded.</p>
              <button
                className="journal-button journal-button--secondary"
                onClick={() => {
                  void libraries.refetch()
                  void links.refetch()
                }}
                type="button"
              >
                Try again
              </button>
            </div>
          )}

          {status === 'success' && owned.length === 0 && (
            <FirstRun
              copyState={copyState}
              onCopyPrompt={() => void copyPrompt()}
              onCreate={create}
              pending={pending}
            />
          )}

          {status === 'success' && owned.length > 0 && creating && (
            <div
              aria-labelledby="visions-new-library"
              className="journal-panel crafting-new"
              id="visions-new-library-form"
              role="group"
            >
              <h4 className="crafting-steps__title" id="visions-new-library">
                New library
              </h4>
              <LibraryForm
                autoFocus
                onCancel={() => setCreating(false)}
                onSubmit={create}
                pending={pending}
                submitLabel="Create library"
              />
            </div>
          )}

          {status === 'success' && owned.length > 0 && (
            <ul className="crafting-libraries">
              {owned.map((library) => {
                const isOn = enabledIds.has(library.id)
                const onId = `library-${library.id}-on`
                const manageId = `library-${library.id}-manage-panel`
                const managing = manageFor.has(library.id)
                return (
                  <li className="journal-panel crafting-library" key={library.id}>
                    {renaming === library.id ? (
                      <LibraryForm
                        autoFocus
                        initial={{ name: library.name, description: library.description ?? '' }}
                        onCancel={() => {
                          setRenaming(null)
                          setFocusTarget({ libraryId: library.id, control: 'manage' })
                        }}
                        onSubmit={async (name, description) => {
                          const updated = await actions.rename(library, name, description)
                          if (updated) {
                            setRenaming(null)
                            setFocusTarget({ libraryId: library.id, control: 'manage' })
                          }
                          return Boolean(updated)
                        }}
                        pending={pending}
                        submitLabel="Save"
                      />
                    ) : (
                      <>
                        <div className="crafting-library__head">
                          <div className="crafting-library__id">
                            <h4 className="crafting-library__name">{library.name}</h4>
                            <p className="crafting-library__summary">{describeLibrary(library)}</p>
                          </div>
                          <div className="journal-check">
                            <input
                              checked={isOn}
                              disabled={pending}
                              id={onId}
                              onChange={(event) =>
                                void actions.setEnabled(
                                  campaignId,
                                  library.id,
                                  event.target.checked,
                                )
                              }
                              type="checkbox"
                            />
                            <label htmlFor={onId}>Use in this campaign</label>
                          </div>
                        </div>
                        {library.description && (
                          <p className="crafting-text crafting-library__description">
                            {library.description}
                          </p>
                        )}
                        <div className="journal-actions crafting-library__actions">
                          <button
                            className="journal-button"
                            disabled={pending}
                            onClick={() => setImporting(library)}
                            type="button"
                          >
                            Import pack
                          </button>
                          <button
                            className="journal-button journal-button--secondary"
                            id={controlId(library.id, 'browse')}
                            onClick={() => setScreen({ type: 'browse', libraryId: library.id })}
                            type="button"
                          >
                            Browse
                          </button>
                          <button
                            aria-controls={manageId}
                            aria-expanded={managing}
                            className="journal-button journal-button--ghost crafting-manage__toggle"
                            id={controlId(library.id, 'manage')}
                            onClick={() => toggleManage(library.id)}
                            type="button"
                          >
                            Manage
                            <PixelIcon name="chevron" />
                          </button>
                        </div>
                        {managing && (
                          <div className="crafting-manage" id={manageId}>
                            <div className="journal-actions">
                              <button
                                className="journal-button journal-button--secondary"
                                disabled={pending}
                                onClick={() => {
                                  actions.clearError()
                                  setDeleting(null)
                                  setRenaming(library.id)
                                }}
                                type="button"
                              >
                                Rename
                              </button>
                              <button
                                className="journal-button journal-button--danger"
                                disabled={pending}
                                onClick={() => void askDelete(library)}
                                type="button"
                              >
                                Delete
                              </button>
                            </div>
                            {deleting?.library.id === library.id && (
                              <div className="journal-alert crafting-confirm" role="alert">
                                <p>
                                  <strong>Delete {library.name}?</strong> Its items, recipes, and
                                  import history are deleted for good.
                                  {deleting.preview.campaigns > 0 &&
                                    ` It is on in ${plural(deleting.preview.campaigns, 'campaign')}, where its visions stop appearing.`}
                                  {deleting.preview.saved > 0 &&
                                    ` ${plural(deleting.preview.saved, 'saved vision')} will be lost.`}
                                  {deleting.preview.linked_items > 0 &&
                                    ` ${plural(deleting.preview.linked_items, 'inventory item')} will stop being linked (the items stay).`}{' '}
                                  This can’t be undone.
                                </p>
                                <div className="journal-actions">
                                  <button
                                    aria-busy={pending || undefined}
                                    className="journal-button journal-button--solid-danger"
                                    disabled={pending}
                                    onClick={() => void confirmDelete()}
                                    type="button"
                                  >
                                    {pending ? 'Deleting…' : 'Delete library'}
                                  </button>
                                  <button
                                    className="journal-button journal-button--ghost"
                                    disabled={pending}
                                    onClick={() => {
                                      setDeleting(null)
                                      setFocusTarget({ libraryId: library.id, control: 'manage' })
                                    }}
                                    type="button"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                            <h5 className="crafting-manage__title">Recent imports</h5>
                            <ImportHistory libraryId={library.id} userId={userId} />
                          </div>
                        )}
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {status === 'success' && foreign.length > 0 && (
            <section aria-labelledby="visions-previous-dm" className="crafting-foreign">
              <h4 className="crafting-foreign__title" id="visions-previous-dm">
                Enabled by a previous DM
              </h4>
              <p className="crafting-hint">
                These libraries belong to someone else and stay on so players keep their visions.
                You can turn them off, but not browse or change them.
              </p>
              <ul className="crafting-libraries">
                {foreign.map((link, position) => (
                  <li className="crafting-library--foreign" key={link.library_id}>
                    <span>Library {position + 1}</span>
                    <button
                      className="journal-button journal-button--secondary"
                      disabled={pending}
                      onClick={() => void actions.setEnabled(campaignId, link.library_id, false)}
                      type="button"
                    >
                      Turn off
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
      )}

      {importing && (
        <PackImportDialog
          actions={actions}
          library={importing}
          onClose={() => setImporting(null)}
          onImported={(result) => {
            onNotice(describeImport(result, importing.name))
            setImporting(null)
          }}
          userId={userId}
        />
      )}
    </div>
  )
}
