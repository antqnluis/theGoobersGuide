import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import '../adventures/adventures.css'
import './npcs.css'
import { closeWithExit } from '../characters/dialogExit'
import { formatMegabytes, maxDocumentBytes } from '../characters/importText'
import { UnsavedChangesDialog } from '../characters/UnsavedChangesDialog'
import { alreadyLogged, npcImportPrompt, parseNpcImport } from './npcImport'
import { npcSubtitle } from './npcRules'
import type { Npc, NpcSummary, NpcVisibility } from './npcTypes'
import type { useNpcActions } from './useNpcActions'

const shownIssues = 20

/**
 * Import NPCs from a chat assistant: copy the prompt, give it to the assistant with notes or a
 * description, paste the JSON it returns, review, and import all of it or none of it. Nothing is
 * saved until the player imports.
 */
export function NpcImportDialog({
  actions,
  existing,
  onClose,
  onImported,
}: {
  actions: Pick<
    ReturnType<typeof useNpcActions>,
    'clearError' | 'error' | 'importMany' | 'pendingAction'
  >
  /** The NPCs already in the log, to point out names that are there already. */
  existing: readonly NpcSummary[]
  onClose: () => void
  onImported: (npcs: Npc[]) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  const jsonId = useId()
  const fileId = useId()
  const visibilityName = useId()
  const [text, setText] = useState('')
  const [visibility, setVisibility] = useState<NpcVisibility>('private')
  const [fileError, setFileError] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const [confirmClose, setConfirmClose] = useState(false)

  const prompt = useMemo(() => npcImportPrompt(), [])
  const parsed = useMemo(() => (text.trim() === '' ? null : parseNpcImport(text)), [text])
  const npcs = useMemo(
    () => (parsed?.kind === 'parsed' && parsed.issues.length === 0 ? parsed.npcs : []),
    [parsed],
  )
  const issues = parsed?.kind === 'parsed' ? parsed.issues : []
  const repeats = useMemo(() => alreadyLogged(npcs, existing), [npcs, existing])
  const pending = actions.pendingAction === 'import'
  const canImport = npcs.length > 0 && !pending

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])
  useEffect(() => headingRef.current?.focus(), [])
  // The error belongs to this dialog's attempt; it starts clean.
  const { clearError } = actions
  useEffect(() => clearError(), [clearError])

  function leave(done: () => void) {
    closeWithExit(ref.current, done)
  }

  function requestClose() {
    if (pending) return
    if (text.trim() !== '') setConfirmClose(true)
    else leave(onClose)
  }

  function change(next: string) {
    setText(next)
    clearError()
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopyState('copied')
    } catch {
      setCopyState('failed')
    }
  }

  async function readFile(file: File | undefined) {
    if (!file) return
    setFileError(null)
    if (file.size >= maxDocumentBytes) {
      setFileError(
        `This file is too large. Use a document under ${formatMegabytes(maxDocumentBytes)}.`,
      )
      return
    }
    try {
      change(await file.text())
    } catch {
      setFileError('That file could not be read. Paste its text instead.')
    }
  }

  async function submit() {
    if (!canImport) return
    const saved = await actions.importMany(npcs, visibility)
    if (saved) leave(() => onImported(saved))
  }

  return (
    <>
      <dialog
        aria-labelledby={titleId}
        className="journal-prompt handoff-dialog npc-import"
        onCancel={(event) => {
          event.preventDefault()
          requestClose()
        }}
        ref={ref}
      >
        <h3 id={titleId} ref={headingRef} tabIndex={-1}>
          Import NPCs
        </h3>
        <p className="handoff-dialog__lede">
          Ask your chat assistant to write up NPCs, from your notes or from a description, and paste
          what it returns. Nothing is saved until you import, and an import is all or nothing.
        </p>

        <details className="handoff-dialog__prompt" open>
          <summary>1. Copy the NPC prompt</summary>
          <p>
            Paste this prompt into your chat, then add your session notes or describe the NPCs you
            want below its last line, for example “three suspicious dockworkers in Saltmarsh”. The
            app never sends it anywhere.
          </p>
          <div className="handoff-dialog__prompt-actions">
            <button
              className="journal-button journal-button--secondary"
              onClick={() => void copyPrompt()}
              type="button"
            >
              Copy NPC prompt
            </button>
            <span className="handoff-dialog__copied" role="status">
              {copyState === 'copied' && 'Copied'}
              {copyState === 'failed' && 'Couldn’t copy. Select the prompt below and copy it.'}
            </span>
          </div>
          <label className="handoff-review__sr" htmlFor={`${jsonId}-prompt`}>
            NPC prompt
          </label>
          <textarea
            className="journal-input handoff-dialog__text"
            id={`${jsonId}-prompt`}
            readOnly
            rows={6}
            value={prompt}
          />
        </details>

        <div className="journal-field">
          <label htmlFor={jsonId}>2. Paste the chat’s answer (JSON)</label>
          <textarea
            aria-describedby={`${jsonId}-hint`}
            className="journal-input handoff-dialog__text"
            disabled={pending}
            id={jsonId}
            onChange={(event) => change(event.target.value)}
            placeholder='{ "format": "the-goobers-guide-npc-pack", "version": 1, … }'
            rows={8}
            spellCheck={false}
            value={text}
          />
          <p className="handoff-dialog__hint" id={`${jsonId}-hint`}>
            Paste the answer, or choose a file under {formatMegabytes(maxDocumentBytes)}. It is
            checked here first, then again by the database.
          </p>
        </div>

        <div className="journal-field">
          <label htmlFor={fileId}>Or upload a file</label>
          <input
            accept=".json,.txt,application/json,text/plain"
            className="journal-input"
            disabled={pending}
            id={fileId}
            onChange={(event) => {
              void readFile(event.target.files?.[0])
              event.target.value = ''
            }}
            type="file"
          />
          {fileError && (
            <p className="journal-error" role="alert">
              {fileError}
            </p>
          )}
        </div>

        <fieldset className="note-form__visibility" disabled={pending}>
          <legend className="journal-label">3. Who can see them</legend>
          <div className="journal-check">
            <input
              checked={visibility === 'private'}
              id={`${visibilityName}-private`}
              name={visibilityName}
              onChange={() => setVisibility('private')}
              type="radio"
            />
            <label htmlFor={`${visibilityName}-private`}>Only you</label>
          </div>
          <div className="journal-check">
            <input
              checked={visibility === 'campaign'}
              id={`${visibilityName}-campaign`}
              name={visibilityName}
              onChange={() => setVisibility('campaign')}
              type="radio"
            />
            <label htmlFor={`${visibilityName}-campaign`}>Shared with the campaign</label>
          </div>
        </fieldset>

        {parsed?.kind === 'rejected' && (
          <p className="journal-alert" role="alert">
            {parsed.message}
          </p>
        )}
        {issues.length > 0 && (
          <div className="journal-alert npc-import__issues" role="alert">
            <p>
              {issues.length === 1 ? '1 problem' : `${issues.length} problems`} to fix before these
              NPCs can be imported. Ask the assistant to correct them, and paste its answer again.
            </p>
            <ul>
              {issues.slice(0, shownIssues).map((issue, index) => (
                <li key={`${issue.path}-${index}`}>
                  <code>{issue.path}</code> {issue.message}
                </li>
              ))}
            </ul>
            {issues.length > shownIssues && <p>…and {issues.length - shownIssues} more.</p>}
          </div>
        )}
        {parsed?.kind === 'parsed' && parsed.ignored.length > 0 && (
          <details className="handoff-review__ignored">
            <summary>Not imported ({parsed.ignored.length})</summary>
            <p>These keys aren’t part of the format, so they are left out:</p>
            <ul>
              {parsed.ignored.slice(0, shownIssues).map((path) => (
                <li key={path}>
                  <code>{path}</code>
                </li>
              ))}
            </ul>
          </details>
        )}

        {npcs.length > 0 && (
          <div className="npc-import__review" role="status">
            <h4>Ready to import: {npcs.length === 1 ? '1 NPC' : `${npcs.length} NPCs`}</h4>
            <ul aria-label="NPCs to import">
              {npcs.map((npc, index) => (
                <li key={`${npc.name}-${index}`}>
                  <strong>{npc.name}</strong>
                  {npcSubtitle(npc) && <span> · {npcSubtitle(npc)}</span>}
                </li>
              ))}
            </ul>
            {repeats.length > 0 && (
              <p className="npc-import__note">
                Already in your log: {repeats.join(', ')}. Importing adds another entry.
              </p>
            )}
          </div>
        )}

        {actions.error && (
          <p className="journal-alert" role="alert">
            {actions.error}
          </p>
        )}

        <div className="journal-prompt__actions handoff-dialog__actions">
          <button
            aria-busy={pending || undefined}
            className="journal-button"
            disabled={!canImport}
            onClick={() => void submit()}
            type="button"
          >
            {pending ? 'Importing…' : npcs.length > 1 ? `Import ${npcs.length} NPCs` : 'Import NPC'}
          </button>
          <button
            className="journal-button journal-button--ghost"
            disabled={pending}
            onClick={requestClose}
            type="button"
          >
            Cancel
          </button>
        </div>
      </dialog>

      {confirmClose && (
        <UnsavedChangesDialog
          discardLabel="Discard NPCs"
          message="You pasted NPCs that haven't been imported. Closing now will discard them."
          onDiscard={() => leave(onClose)}
          onKeep={() => setConfirmClose(false)}
          title="Discard these NPCs?"
        />
      )}
    </>
  )
}
