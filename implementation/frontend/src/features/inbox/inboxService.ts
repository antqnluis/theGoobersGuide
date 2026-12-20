import { supabase } from '../../lib/supabase'
import type { ActivityItem, ActivityPage, InboxCount, NeedsYouItem } from './inboxTypes'

export const activityPageSize = 30

type ActivityRow = {
  id: string
  kind: string
  campaign_id: string | null
  subject_type: string
  subject_id: string | null
  payload: unknown
  group_count: number
  created_at: string
  read_at: string | null
  campaigns: { name: string } | null
}

function toActivityItem(row: ActivityRow): ActivityItem {
  const payload =
    row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {}
  return {
    id: row.id,
    kind: row.kind,
    campaign_id: row.campaign_id,
    // The live name when the player can still read the campaign, else the snapshot.
    campaign_name:
      row.campaigns?.name ??
      (typeof payload.campaign_name === 'string' ? payload.campaign_name : null),
    subject_type: row.subject_type,
    subject_id: row.subject_id,
    actor_name: typeof payload.actor_name === 'string' ? payload.actor_name : null,
    payload,
    group_count: row.group_count,
    created_at: row.created_at,
    read_at: row.read_at,
  }
}

/** Row Level Security decides what the player can see; this only narrows and pages it. */
export async function fetchActivity(
  campaignId: string | null,
  before: string | null,
): Promise<ActivityPage> {
  let query = supabase
    .from('notifications')
    .select(
      'id, kind, campaign_id, subject_type, subject_id, payload, group_count, created_at, read_at, campaigns(name)',
    )
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(activityPageSize + 1)
  if (campaignId) query = query.eq('campaign_id', campaignId)
  if (before) query = query.lt('created_at', before)

  const { data, error } = await query
  if (error) throw error
  const rows = (data ?? []) as unknown as ActivityRow[]
  const page = rows.slice(0, activityPageSize).map(toActivityItem)
  return {
    items: page,
    nextCursor: rows.length > activityPageSize ? (page.at(-1)?.created_at ?? null) : null,
  }
}

export async function fetchNeedsYou(campaignId: string | null): Promise<NeedsYouItem[]> {
  const { data, error } = await supabase.rpc('get_my_needs_you', {
    p_campaign_id: campaignId ?? undefined,
  })
  if (error) throw error
  return (Array.isArray(data) ? data : []) as unknown as NeedsYouItem[]
}

export async function fetchInboxCounts(): Promise<InboxCount[]> {
  const { data, error } = await supabase.rpc('count_my_inbox')
  if (error) throw error
  return (data ?? []) as InboxCount[]
}

export async function markNotificationsRead(ids: string[]) {
  const { error } = await supabase.rpc('mark_notifications_read', { p_ids: ids })
  if (error) throw error
}

export async function markAllNotificationsRead(campaignId: string | null) {
  const { error } = await supabase.rpc('mark_all_notifications_read', {
    p_campaign_id: campaignId ?? undefined,
  })
  if (error) throw error
}

export const mutableCategories = ['campaign', 'party', 'adventures', 'notes', 'crafting'] as const
export type MutableCategory = (typeof mutableCategories)[number]

/** The categories this player muted in one campaign (empty when none). */
export async function fetchMutedCategories(campaignId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('notification_preferences')
    .select('muted_categories')
    .eq('campaign_id', campaignId)
    .maybeSingle()
  if (error) throw error
  return data?.muted_categories ?? []
}

export async function setCategoryMuted(
  campaignId: string,
  category: MutableCategory,
  muted: boolean,
) {
  const { error } = await supabase.rpc('set_notification_category_muted', {
    p_campaign_id: campaignId,
    p_category: category,
    p_muted: muted,
  })
  if (error) throw error
}
