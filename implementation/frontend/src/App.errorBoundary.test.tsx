import { cleanup, render, screen } from '@testing-library/react'
import type { Session } from '@supabase/supabase-js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { getAuthSession, subscribeToAuthState } from './features/auth/authService'

// The inbox opens a Realtime socket and queries the database; these tests cover the shell, not it.
vi.mock('./features/inbox/useInbox', () => ({
  useInboxLive: () => 'off',
  useInboxCounts: () => ({ data: [] }),
}))
vi.mock('./features/inbox/InboxButton', () => ({ InboxButton: () => null }))

vi.mock('./features/auth/authService', () => ({
  getAuthSession: vi.fn(),
  signInWithPassword: vi.fn(),
  signOutFromAuth: vi.fn(),
  signUpWithPassword: vi.fn(),
  subscribeToAuthState: vi.fn(),
}))

// The campaign list crashes while rendering, as a page would on data it did not expect.
vi.mock('./features/campaigns/CampaignSelectorLayout', () => ({
  CampaignSelectorLayout: () => {
    const campaigns = undefined as unknown as Array<{ name: string }>
    return <h1>{campaigns.map((campaign) => campaign.name)}</h1>
  },
}))

const session = {
  access_token: 'test-access-token',
  refresh_token: 'test-refresh-token',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: { id: 'player-1', email: 'player@example.com' },
} as Session

let consoleError: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  vi.resetAllMocks()
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  window.matchMedia = vi.fn().mockReturnValue({ matches: false })
  window.history.replaceState({}, '', '/')
  vi.mocked(getAuthSession).mockResolvedValue({ data: { session }, error: null } as Awaited<
    ReturnType<typeof getAuthSession>
  >)
  vi.mocked(subscribeToAuthState).mockReturnValue(() => undefined)
})

afterEach(() => {
  cleanup()
  consoleError.mockRestore()
})

it('shows the error screen instead of a blank page when a signed-in page crashes', async () => {
  render(<App />)

  expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toHaveFocus()
  expect(window.location.pathname).toBe('/app/campaigns')
  expect(screen.getByRole('button', { name: 'Reload the page' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Back to your campaigns' })).toBeVisible()
  expect(consoleError).toHaveBeenCalled()
})
