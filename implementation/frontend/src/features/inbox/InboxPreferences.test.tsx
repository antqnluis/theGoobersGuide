import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InboxPreferences } from './InboxPreferences'

const service = vi.hoisted(() => ({
  fetchMutedCategories: vi.fn(),
  setCategoryMuted: vi.fn(),
}))
vi.mock('./inboxService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./inboxService')>()),
  ...service,
}))

function renderPreferences() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <InboxPreferences campaignId="c1" userId="u1" />
    </QueryClientProvider>,
  )
}

describe('InboxPreferences', () => {
  afterEach(cleanup)
  beforeEach(() => {
    vi.clearAllMocks()
    service.setCategoryMuted.mockResolvedValue(undefined)
  })

  it('shows every category as on unless it is muted, and saves a change', async () => {
    service.fetchMutedCategories.mockResolvedValue(['notes'])
    renderPreferences()

    const notes = await screen.findByRole('checkbox', { name: 'Notes and NPCs' })
    expect(notes).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Adventures' })).toBeChecked()

    await userEvent.click(screen.getByRole('checkbox', { name: 'Adventures' }))
    await waitFor(() =>
      expect(service.setCategoryMuted).toHaveBeenCalledWith('c1', 'adventures', true),
    )
    await userEvent.click(notes)
    await waitFor(() => expect(service.setCategoryMuted).toHaveBeenCalledWith('c1', 'notes', false))
  })

  it('says so when the settings cannot be loaded or saved', async () => {
    service.fetchMutedCategories.mockRejectedValueOnce(new Error('offline'))
    renderPreferences()
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument()

    service.fetchMutedCategories.mockResolvedValue([])
    service.setCategoryMuted.mockRejectedValue(new Error('nope'))
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Party and characters' }))
    expect(await screen.findByText(/couldn't save that/)).toBeInTheDocument()
  })
})
