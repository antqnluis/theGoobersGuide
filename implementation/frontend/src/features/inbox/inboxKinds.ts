import type { ActivityItem } from './inboxTypes.ts'

/**
 * Every stored notification kind and how it reads. One exhaustive map: the local-stack inbox suite
 * checks its keys against `public.notification_kinds`, so a kind added in a migration cannot ship
 * without a sentence here. Keep this module free of React and Supabase imports so tests can load it.
 */
type KindCopy = {
  sentence: (item: ActivityItem) => string
  /** The route that shows the subject, or null when there is nothing to open. */
  route: (item: ActivityItem) => string | null
}

const who = (item: ActivityItem) => item.actor_name ?? 'Someone'
const where = (item: ActivityItem) =>
  item.campaign_name ??
  (typeof item.payload.campaign_name === 'string' ? item.payload.campaign_name : 'a campaign')
const campaignRoute = (item: ActivityItem) =>
  item.campaign_id ? `/app/campaigns/${item.campaign_id}` : null

export const inboxKinds = {
  campaign_invited: {
    sentence: (item) => `${who(item)} invited you to ${where(item)}`,
    // The invitation itself is answered under "Needs you" while it is pending.
    route: () => null,
  },
  member_joined: {
    sentence: (item) => `${who(item)} joined ${where(item)}`,
    route: campaignRoute,
  },
  long_rest_called: {
    sentence: (item) =>
      item.group_count > 1
        ? `${item.group_count} long rests were called in ${where(item)}`
        : `${who(item)} called a long rest in ${where(item)}`,
    route: campaignRoute,
  },
} satisfies Record<string, KindCopy>

export type InboxKind = keyof typeof inboxKinds

const copyFor = (kind: string): KindCopy | null =>
  Object.hasOwn(inboxKinds, kind) ? inboxKinds[kind as InboxKind] : null

/** A kind this build does not know (a newer migration) still reads sensibly. */
export function activitySentence(item: ActivityItem) {
  return copyFor(item.kind)?.sentence(item) ?? `Something happened in ${where(item)}`
}

export function activityRoute(item: ActivityItem) {
  return copyFor(item.kind)?.route(item) ?? null
}
