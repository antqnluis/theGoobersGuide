import { expect, test } from '@playwright/test'
import { cleanup, createCampaign, invite, newPlayers, PASSWORD } from './support/localPlayers.ts'

// M05: the header inbox and the camp's Notice board, against the real local stack. Light on
// resources: one context, reduced motion, opened through the Places list rather than the scene.

test('a player sees a joiner in the header inbox and at the camp notice board, and reads it away', async ({
  browser,
}) => {
  test.setTimeout(120_000)
  const { players } = await newPlayers(['owner', 'guest'])
  const { owner, guest } = players
  let campaignId = ''
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  try {
    campaignId = await createCampaign(owner, 'Notice board camp')
    await invite(owner, campaignId, guest)

    const page = await context.newPage()
    await page.goto('/login')
    await page.getByLabel('Username or email').fill(`${owner.username}@example.com`)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).toHaveURL(/\/app\/campaigns$/)

    // The header badge counts the answer and the joiner, and the popover lists them.
    const trigger = page.getByRole('button', { name: 'Inbox, 2 new' })
    await expect(trigger).toBeVisible()
    await trigger.click()
    const popover = page.getByRole('region', { name: 'Inbox' })
    await expect(popover.getByText(`${guest.username} joined Notice board camp`)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(popover).toBeHidden()

    // The camp's Places list counts it too, and the Notices page shows only this campaign.
    await page.goto(`/app/campaigns/${campaignId}`)
    const places = page.getByRole('list', { name: 'Camp places' })
    await places.getByRole('button', { name: 'Notices, 2 new' }).click()
    const dialog = page.getByRole('dialog', { name: 'Notices' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(`${guest.username} joined Notice board camp`)).toBeVisible()

    await dialog.getByRole('button', { name: 'Mark all read' }).click()
    await expect(dialog.getByRole('button', { name: 'Mark all read' })).toBeHidden()
    await dialog.getByRole('button', { name: 'Back to camp' }).click()
    await expect(places.getByRole('button', { name: /^Notices/ })).toBeVisible()
    await expect(places.getByRole('button', { name: 'Notices, 2 new' })).toBeHidden()
  } finally {
    await context.close()
    await cleanup(players, [campaignId])
  }
})

test('inside a camp, "Back to campaigns" counts news from everywhere else', async ({ browser }) => {
  test.setTimeout(120_000)
  const { players } = await newPlayers(['owner', 'guest'])
  const { owner, guest } = players
  const ids: string[] = []
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  try {
    const quiet = await createCampaign(owner, 'Quiet camp')
    const busy = await createCampaign(owner, 'Busy camp')
    ids.push(quiet, busy)
    await invite(owner, busy, guest)

    const page = await context.newPage()
    await page.goto('/login')
    await page.getByLabel('Username or email').fill(`${owner.username}@example.com`)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).toHaveURL(/\/app\/campaigns$/)

    // The answer and the joiner are news for the busy camp, so the quiet camp's way out shows it.
    await page.goto(`/app/campaigns/${quiet}`)
    await expect(
      page.getByRole('link', { name: 'Back to campaigns 2 new in other campaigns' }),
    ).toBeVisible()

    // Inside the busy camp that news is local, so the link carries nothing.
    await page.goto(`/app/campaigns/${busy}`)
    await expect(page.getByRole('link', { name: 'Back to campaigns', exact: true })).toBeVisible()
  } finally {
    await context.close()
    await cleanup(players, ids)
  }
})
