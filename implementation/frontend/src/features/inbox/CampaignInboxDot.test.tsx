import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CampaignInboxDot } from './CampaignInboxDot'

const service = vi.hoisted(() => ({ fetchInboxCounts: vi.fn() }))
vi.mock('./inboxService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./inboxService')>()),
  ...service,
}))

function renderDot(campaignId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <p data-testid="name">
        World
        <CampaignInboxDot campaignId={campaignId} userId="u1" />
      </p>
    </QueryClientProvider>,
  )
}

describe('CampaignInboxDot', () => {
  afterEach(cleanup)

  it('says how many are waiting in that campaign only', async () => {
    service.fetchInboxCounts.mockResolvedValue([
      { campaign_id: 'c1', needs_you: 1, unread: 2 },
      { campaign_id: 'c2', needs_you: 0, unread: 5 },
      { campaign_id: null, needs_you: 1, unread: 0 },
    ])
    renderDot('c1')
    expect(await screen.findByText(', 3 new')).toBeInTheDocument()
  })

  it('shows nothing when nothing is waiting', async () => {
    service.fetchInboxCounts.mockResolvedValue([{ campaign_id: 'c2', needs_you: 0, unread: 5 }])
    renderDot('c1')
    await vi.waitFor(() => expect(service.fetchInboxCounts).toHaveBeenCalled())
    expect(screen.getByTestId('name')).toHaveTextContent(/^World$/)
  })
})
