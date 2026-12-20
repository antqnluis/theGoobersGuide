import { CampPanel } from '../campaigns/camp/CampPanel'
import { InboxPanel } from './InboxPanel'
import { InboxPreferences } from './InboxPreferences'

/**
 * The camp's Notice board: this campaign's requests and activity. Mounted only once opened, so
 * its queries wait for the first visit; the header badge and the plate count come from the shared
 * counts query.
 */
export function CampInbox({
  campaignId,
  enabled,
  userId,
}: {
  campaignId: string
  enabled: boolean
  userId: string
}) {
  return (
    <CampPanel headingId="camp-inbox-heading" icon="flag" place="Notice board" title="Notices">
      {enabled && (
        <>
          <InboxPanel campaignId={campaignId} userId={userId} />
          <InboxPreferences campaignId={campaignId} userId={userId} />
        </>
      )}
    </CampPanel>
  )
}
