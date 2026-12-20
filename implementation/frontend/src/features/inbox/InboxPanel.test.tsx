import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { respondToCampaignInvitation } from '../campaigns/campaignInvitations'
import { InboxPanel } from './InboxPanel'
import {
  fetchActivity,
  fetchNeedsYou,
  markAllNotificationsRead,
  markNotificationsRead,
} from './inboxService'
import type { ActivityItem, NeedsYouItem } from './inboxTypes'

vi.mock('./inboxService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./inboxService')>()),
  fetchActivity: vi.fn(),
  fetchNeedsYou: vi.fn(),
  markNotificationsRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
}))
vi.mock('../campaigns/campaignInvitations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../campaigns/campaignInvitations')>()),
  respondToCampaignInvitation: vi.fn(),
}))

const userId = '00000000-0000-4000-8000-000000000001'

const activity = (overrides: Partial<ActivityItem> = {}): ActivityItem => ({
  id: 'n1',
  kind: 'member_joined',
  campaign_id: 'c1',
  campaign_name: 'Lantern Vale',
  subject_type: 'campaign_member',
  subject_id: 's1',
  actor_name: 'Mira',
  payload: {},
  group_count: 1,
  created_at: new Date().toISOString(),
  read_at: null,
  ...overrides,
})

const invitation: NeedsYouItem = {
  type: 'campaign_invitation',
  id: 'inv1',
  campaign_id: null,
  campaign_name: 'The Red Hand',
  subject_id: 'inv1',
  actor_name: 'Tomas',
  created_at: new Date().toISOString(),
}

function setup(campaignId: string | null = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <InboxPanel campaignId={campaignId} userId={userId} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return queryClient
}

beforeEach(() => {
  vi.mocked(fetchNeedsYou).mockReset().mockResolvedValue([])
  vi.mocked(fetchActivity).mockReset().mockResolvedValue({ items: [], nextCursor: null })
  vi.mocked(markNotificationsRead).mockReset().mockResolvedValue(undefined)
  vi.mocked(markAllNotificationsRead).mockReset().mockResolvedValue(undefined)
  vi.mocked(respondToCampaignInvitation).mockReset().mockResolvedValue(undefined)
})
afterEach(cleanup)

describe('InboxPanel', () => {
  it('shows a loading state, then the empty state', async () => {
    setup()
    expect(screen.getByRole('status')).toHaveTextContent('Loading your inbox')
    expect(await screen.findByText('Nothing new since you were last here.')).toBeInTheDocument()
  })

  it('shows an error with a retry that loads again', async () => {
    vi.mocked(fetchActivity).mockRejectedValueOnce(new Error('offline'))
    const user = userEvent.setup()
    setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Nothing new since you were last here.')).toBeInTheDocument()
  })

  it('lists requests under "Needs you" and answers an invitation', async () => {
    vi.mocked(fetchNeedsYou).mockResolvedValue([invitation])
    const user = userEvent.setup()
    setup()
    const section = await screen.findByRole('region', { name: /Needs you/ })
    expect(within(section).getByText('Tomas invited you to The Red Hand')).toBeInTheDocument()
    await user.click(
      within(section).getByRole('button', { name: 'Accept invitation to The Red Hand' }),
    )
    await waitFor(() => expect(respondToCampaignInvitation).toHaveBeenCalledWith('inv1', true))
  })

  it('shows activity by day, marks one read, and marks all read', async () => {
    vi.mocked(fetchActivity).mockResolvedValue({
      items: [activity(), activity({ id: 'n2', kind: 'long_rest_called', read_at: '2026-12-20' })],
      nextCursor: null,
    })
    const user = userEvent.setup()
    setup()
    expect(await screen.findByText('Today')).toBeInTheDocument()
    expect(screen.getByText('Mira joined Lantern Vale')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^Mark as read:/ })).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Mark as read: Mira joined Lantern Vale' }))
    await waitFor(() => expect(markNotificationsRead).toHaveBeenCalledWith(['n1']))

    await user.click(screen.getByRole('button', { name: 'Mark all read' }))
    await waitFor(() => expect(markAllNotificationsRead).toHaveBeenCalledWith(null))
  })

  it('scopes every query to one campaign when given one', async () => {
    setup('c1')
    await screen.findByText('Nothing new since you were last here.')
    expect(fetchNeedsYou).toHaveBeenCalledWith('c1')
    expect(fetchActivity).toHaveBeenCalledWith('c1', null)
  })

  it('pages older activity on request', async () => {
    vi.mocked(fetchActivity)
      .mockResolvedValueOnce({ items: [activity()], nextCursor: '2026-12-01T00:00:00Z' })
      .mockResolvedValueOnce({
        items: [activity({ id: 'n9', actor_name: 'Old Friend' })],
        nextCursor: null,
      })
    const user = userEvent.setup()
    setup()
    await user.click(await screen.findByRole('button', { name: 'Show older' }))
    expect(await screen.findByText('Old Friend joined Lantern Vale')).toBeInTheDocument()
    expect(fetchActivity).toHaveBeenLastCalledWith(null, '2026-12-01T00:00:00Z')
  })
})
