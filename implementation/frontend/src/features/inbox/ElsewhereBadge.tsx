import { elsewhereInbox } from './inboxQueries'
import { useInboxCounts } from './useInbox'
import './inbox.css'

/**
 * Inside a camp the header has no inbox button, so "Back to campaigns" carries what is waiting
 * everywhere else: other campaigns, and invitations that belong to none.
 */
export function ElsewhereBadge({ userId, campaignId }: { userId: string; campaignId: string }) {
  const counts = useInboxCounts(userId)
  const elsewhere = elsewhereInbox(counts.data, campaignId)
  if (elsewhere === 0) return null
  return (
    <>
      <span aria-hidden="true" className="inbox-badge inbox-badge--inline">
        {elsewhere > 99 ? '99+' : elsewhere}
      </span>
      <span className="visually-hidden">{elsewhere} new in other campaigns</span>
    </>
  )
}
