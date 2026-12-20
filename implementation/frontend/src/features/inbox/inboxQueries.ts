import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'
import {
  fetchActivity,
  fetchInboxCounts,
  fetchMutedCategories,
  fetchNeedsYou,
} from './inboxService'
import type { InboxCount } from './inboxTypes'

/** Everything the inbox caches for one player, so a single invalidation refreshes all of it. */
export const inboxKey = (userId: string) => ['inbox', userId] as const

export const inboxCountsOptions = (userId: string) =>
  queryOptions({
    queryKey: [...inboxKey(userId), 'counts'],
    queryFn: fetchInboxCounts,
    refetchOnWindowFocus: true,
  })

export const needsYouOptions = (userId: string, campaignId: string | null) =>
  queryOptions({
    queryKey: [...inboxKey(userId), 'needs-you', campaignId],
    queryFn: () => fetchNeedsYou(campaignId),
    refetchOnWindowFocus: true,
  })

export const mutedCategoriesOptions = (userId: string, campaignId: string) =>
  queryOptions({
    queryKey: [...inboxKey(userId), 'muted', campaignId],
    queryFn: () => fetchMutedCategories(campaignId),
  })

export const activityOptions = (userId: string, campaignId: string | null) =>
  infiniteQueryOptions({
    queryKey: [...inboxKey(userId), 'activity', campaignId],
    queryFn: ({ pageParam }) => fetchActivity(campaignId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    refetchOnWindowFocus: true,
  })

/** What the header badge shows: requests waiting plus unread activity, over every campaign. */
export function totalInbox(counts: InboxCount[] | undefined) {
  return (counts ?? []).reduce((sum, row) => sum + row.needs_you + row.unread, 0)
}

/** The same for one campaign (the camp's notice board). */
export function campaignInbox(counts: InboxCount[] | undefined, campaignId: string) {
  return (counts ?? [])
    .filter((row) => row.campaign_id === campaignId)
    .reduce((sum, row) => sum + row.needs_you + row.unread, 0)
}

/** Everything waiting outside one campaign: other campaigns, and requests that belong to none. */
export function elsewhereInbox(counts: InboxCount[] | undefined, campaignId: string) {
  return (counts ?? [])
    .filter((row) => row.campaign_id !== campaignId)
    .reduce((sum, row) => sum + row.needs_you + row.unread, 0)
}
