import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentFormats, npcPackVersion } from '../characters/importText'
import { NpcImportDialog } from './NpcImportDialog'
import { summarizeNpc } from './npcRules'
import { npc } from './npcTestData'

afterEach(cleanup)

function setup(overrides: Record<string, unknown> = {}, existing = [summarizeNpc(npc())]) {
  const actions = {
    error: null as string | null,
    clearError: vi.fn(),
    pendingAction: null,
    importMany: vi.fn().mockResolvedValue([npc()]),
    ...overrides,
  }
  const onClose = vi.fn()
  const onImported = vi.fn()
  render(
    <NpcImportDialog
      actions={actions as never}
      existing={existing}
      onClose={onClose}
      onImported={onImported}
    />,
  )
  return { actions, onClose, onImported, user: userEvent.setup() }
}

const field = () => screen.getByLabelText(/Paste the chat’s answer/)
const doc = (npcs: unknown) =>
  JSON.stringify({ format: documentFormats.npcs, version: npcPackVersion, npcs })

describe('NpcImportDialog', () => {
  it('offers the prompt to copy', async () => {
    const { user } = setup()
    // userEvent installs its own clipboard; watch that one.
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Copy NPC prompt' }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(documentFormats.npcs))
    expect(screen.getByText('Copied')).toBeTruthy()
  })

  it('reviews pasted NPCs, notes repeats, and imports them with the chosen visibility', async () => {
    const { actions, onImported, user } = setup()
    expect(screen.getByRole('button', { name: 'Import NPC' }).hasAttribute('disabled')).toBe(true)
    await user.click(field())
    await user.paste(
      doc([
        { name: 'Brenna Ashdown', role: 'Innkeeper', location: 'Stag' },
        { name: 'Old Tam', role: 'Ferryman' },
      ]),
    )
    const review = screen.getByRole('list', { name: 'NPCs to import' })
    expect(review.textContent).toContain('Brenna Ashdown · Innkeeper · Stag')
    expect(review.textContent).toContain('Old Tam · Ferryman')
    expect(screen.getByText(/Already in your log: Brenna Ashdown/)).toBeTruthy()

    await user.click(screen.getByLabelText('Shared with the campaign'))
    await user.click(screen.getByRole('button', { name: 'Import 2 NPCs' }))
    expect(actions.importMany).toHaveBeenCalledWith(
      [
        { name: 'Brenna Ashdown', role: 'Innkeeper', location: 'Stag', body: '' },
        { name: 'Old Tam', role: 'Ferryman', location: '', body: '' },
      ],
      'campaign',
    )
    expect(onImported).toHaveBeenCalled()
  })

  it('lists problems and keeps Import disabled until they are fixed', async () => {
    const { actions, user } = setup()
    await user.click(field())
    await user.paste(doc([{ role: 'No name' }]))
    expect(screen.getByRole('alert').textContent).toContain('npcs[0].name')
    expect(screen.getByRole('button', { name: 'Import NPC' }).hasAttribute('disabled')).toBe(true)
    expect(actions.importMany).not.toHaveBeenCalled()
  })

  it('refuses another Goobers Guide format with a pointer to its own import', async () => {
    const { user } = setup()
    await user.click(field())
    await user.paste(JSON.stringify({ format: documentFormats.crafting, version: 1 }))
    expect(screen.getByRole('alert').textContent).toContain('crafting pack')
  })

  it('keeps the dialog open and shows the error when the import fails', async () => {
    const { onImported, user } = setup({
      importMany: vi.fn().mockResolvedValue(null),
      error: 'Nothing was saved.',
    })
    await user.click(field())
    await user.paste(doc([{ name: 'Tam' }]))
    await user.click(screen.getByRole('button', { name: 'Import NPC' }))
    expect(onImported).not.toHaveBeenCalled()
    expect(screen.getByText('Nothing was saved.')).toBeTruthy()
  })

  it('asks before discarding pasted NPCs', async () => {
    const { onClose, user } = setup()
    await user.click(field())
    await user.paste(doc([{ name: 'Tam' }]))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Discard NPCs' }))
    expect(onClose).toHaveBeenCalled()
  })
})
