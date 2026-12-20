import { campaignInbox } from './inboxQueries'
import { useInboxCounts } from './useInbox'
import './inbox.css'

/**
 * A dot (and a spoken "N new") beside a campaign's name when it has requests or unread activity.
 * It reads the same shared counts as the header badge, so it needs no query of its own.
 */
export function CampaignInboxDot({ userId, campaignId }: { userId: string; campaignId: string }) {
  const counts = useInboxCounts(userId)
  const waiting = campaignInbox(counts.data, campaignId)
  if (waiting === 0) return null
  return (
    <>
      <span aria-hidden="true" className="campaign-inbox-dot" />
      <span className="visually-hidden">, {waiting} new</span>
    </>
  )
}
