import { expect, test } from '@playwright/test'
import { corsHeaders, mockCampaignApi, redHand, ownerId, signIn } from './support/campMocks.ts'

// M05: the inbox, with the API mocked. The header button opens the player's inbox over a short
// phone viewport without WebGL; an invitation is answered under "Needs you", and "What happened"
// is marked read. Real rows, Realtime, and RLS are covered by the local-stack specs.

const activity = (overrides: Record<string, unknown> = {}) => ({
  id: 'n1',
  kind: 'member_joined',
  campaign_id: redHand.id,
  subject_type: 'campaign_member',
  subject_id: 's1',
  payload: { actor_name: 'Mira' },
  group_count: 1,
  created_at: new Date().toISOString(),
  read_at: null,
  campaigns: { name: redHand.name },
  ...overrides,
})

test('answers an invitation and marks activity read from the inbox on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 568 })
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(getContext, canvas, args) {
        return args[0] === 'webgl2' ? null : Reflect.apply(getContext, canvas, args)
      },
    })
  })
  const campaigns = await mockCampaignApi(page, [], { memberMode: true })
  let invitations = [
    {
      type: 'campaign_invitation',
      id: 'invite-1',
      campaign_id: null,
      campaign_name: 'The Red Hand',
      subject_id: 'invite-1',
      actor_name: 'game_master',
      created_at: new Date().toISOString(),
    },
  ]
  let rows: ReturnType<typeof activity>[] = [activity()]
  let listUnavailable = true

  await page.route('**/rest/v1/rpc/*', async (route) => {
    const request = route.request()
    const headers = corsHeaders()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const name = new URL(request.url()).pathname.split('/').pop()
    switch (name) {
      case 'count_my_inbox':
        return route.fulfill({
          headers,
          json: [
            { campaign_id: null, needs_you: invitations.length, unread: 0 },
            {
              campaign_id: redHand.id,
              needs_you: 0,
              unread: rows.filter((r) => !r.read_at).length,
            },
          ].filter((row) => row.needs_you + row.unread > 0),
        })
      case 'get_my_needs_you':
        return listUnavailable
          ? route.fulfill({ status: 400, headers, json: { message: 'Temporary inbox error' } })
          : route.fulfill({ headers, json: invitations })
      case 'respond_to_campaign_invitation': {
        const { p_accept: accept } = request.postDataJSON()
        if (accept) campaigns.push({ ...redHand, owner_id: ownerId })
        invitations = []
        return route.fulfill({ status: 204, headers })
      }
      case 'mark_all_notifications_read':
        rows = rows.map((row) => ({ ...row, read_at: new Date().toISOString() as never }))
        return route.fulfill({ headers, json: 1 })
      default:
        return route.fallback()
    }
  })
  await page.route('**/rest/v1/notifications*', async (route) => {
    const headers = corsHeaders()
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    return route.fulfill({ headers, json: rows })
  })

  await signIn(page)
  const inbox = page.getByRole('button', { name: /^Inbox/ })
  await expect(inbox).toHaveAccessibleName('Inbox, 2 new')
  await inbox.click()

  // A failed load says so and can be retried.
  await expect(page.getByText('Your inbox could not be loaded.')).toBeVisible()
  listUnavailable = false
  await page.getByRole('button', { name: 'Try again' }).click()

  const accept = page.getByRole('button', { name: 'Accept invitation to The Red Hand' })
  await expect(accept).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('Mira joined The Red Hand')).toBeVisible()
  await expect(page.locator('.galaxy-backdrop canvas')).toHaveCount(0)

  await accept.click()
  await expect(page.getByText('invited you to The Red Hand')).toHaveCount(0)
  await expect(inbox).toHaveAccessibleName('Inbox, 1 new')

  await page.getByRole('button', { name: 'Mark all read' }).click()
  await expect(inbox).toHaveAccessibleName('Inbox')
  await expect(page.getByRole('button', { name: /^Mark as read/ })).toHaveCount(0)

  // Escape closes the popover and returns focus to the button.
  await page.keyboard.press('Escape')
  await expect(inbox).toHaveAttribute('aria-expanded', 'false')
  await expect(inbox).toBeFocused()
})
