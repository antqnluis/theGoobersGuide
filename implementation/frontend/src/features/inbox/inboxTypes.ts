export type NeedsYouType =
  'campaign_invitation' | 'adventure_invitation' | 'adventure_approval' | 'adventure_share'

/** A request waiting for the signed-in player, read live from its source table. */
export type NeedsYouItem = {
  type: NeedsYouType
  id: string
  /** Null for a campaign invitation: the player is not a member yet. */
  campaign_id: string | null
  campaign_name: string
  subject_id: string
  title?: string
  actor_name?: string | null
  created_at: string
}

/** One "What happened" row. */
export type ActivityItem = {
  id: string
  kind: string
  campaign_id: string | null
  campaign_name: string | null
  subject_type: string
  subject_id: string | null
  actor_name: string | null
  payload: Record<string, unknown>
  group_count: number
  created_at: string
  read_at: string | null
}

export type ActivityPage = {
  items: ActivityItem[]
  /** `created_at` of the last item when older rows remain, else null. */
  nextCursor: string | null
}

/** Requests waiting and unread activity for one campaign (null: outside any campaign). */
export type InboxCount = {
  campaign_id: string | null
  needs_you: number
  unread: number
}
