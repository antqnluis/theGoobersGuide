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
const text = (item: ActivityItem, key: string) => {
  const value = item.payload[key]
  return typeof value === 'string' && value !== '' ? value : null
}
/** The campaign's camp, opened at a destination when one is named (`?place=`). */
const campaignRoute = (place?: string) => (item: ActivityItem) =>
  item.campaign_id ? `/app/campaigns/${item.campaign_id}${place ? `?place=${place}` : ''}` : null
const character = (item: ActivityItem) => text(item, 'character_name') ?? 'A character'
const adventure = (item: ActivityItem) => {
  const title = text(item, 'adventure_title')
  return title ? `“${title}”` : 'an adventure'
}
const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : null

export const inboxKinds = {
  campaign_invited: {
    sentence: (item) => `${who(item)} invited you to ${where(item)}`,
    // The invitation itself is answered under "Needs you" while it is pending.
    route: () => null,
  },
  member_joined: {
    sentence: (item) => `${who(item)} joined ${where(item)}`,
    route: campaignRoute(),
  },
  long_rest_called: {
    sentence: (item) =>
      item.group_count > 1
        ? `${item.group_count} long rests were called in ${where(item)}`
        : `${who(item)} called a long rest in ${where(item)}`,
    route: campaignRoute('visions'),
  },
  // Phase 2: campaign and membership.
  campaign_invitation_answered: {
    sentence: (item) =>
      `${who(item)} ${item.payload.accepted === true ? 'accepted' : 'declined'} your invitation to ${where(item)}`,
    route: campaignRoute('party'),
  },
  campaign_invitation_cancelled: {
    sentence: (item) => `${who(item)} withdrew the invitation to ${where(item)}`,
    route: () => null,
  },
  member_left: {
    sentence: (item) => `${who(item)} left ${where(item)}`,
    route: campaignRoute('party'),
  },
  member_removed: {
    sentence: (item) => `You were removed from ${where(item)}`,
    route: () => null,
  },
  ownership_transferred: {
    sentence: (item) =>
      `${who(item)} made ${text(item, 'new_owner_name') ?? 'someone else'} the owner of ${where(item)}`,
    route: campaignRoute('settings'),
  },
  campaign_renamed: {
    sentence: (item) =>
      `${who(item)} renamed ${text(item, 'old_name') ?? 'the campaign'} to ${where(item)}`,
    route: campaignRoute(),
  },
  campaign_deleted: {
    sentence: (item) => `${who(item)} deleted ${where(item)}`,
    route: () => null,
  },
  overview_announcement: {
    sentence: (item) => `${who(item)} posted an announcement in ${where(item)}`,
    route: campaignRoute('overview'),
  },
  overview_updated: {
    sentence: (item) => `${who(item)} updated the overview of ${where(item)}`,
    route: campaignRoute('overview'),
  },
  next_session_scheduled: {
    sentence: (item) => {
      const date = when(text(item, 'next_session_at'))
      return date
        ? `${who(item)} scheduled the next session of ${where(item)} for ${date}`
        : `${who(item)} scheduled the next session of ${where(item)}`
    },
    route: campaignRoute('overview'),
  },
  camp_appearance_changed: {
    sentence: (item) => `${who(item)} changed how they look at the camp of ${where(item)}`,
    route: campaignRoute('party'),
  },
  next_session_soon: {
    sentence: (item) => {
      const date = when(text(item, 'next_session_at'))
      return date
        ? `The next session of ${where(item)} is coming up: ${date}`
        : `The next session of ${where(item)} is coming up`
    },
    route: campaignRoute('overview'),
  },
  // Phase 3: party and characters.
  character_joined_party: {
    sentence: (item) => `${character(item)} joined the party in ${where(item)}`,
    route: campaignRoute('party'),
  },
  character_left_party: {
    sentence: (item) => `${character(item)} left the party in ${where(item)}`,
    route: campaignRoute('party'),
  },
  character_status_changed: {
    sentence: (item) => {
      const status = text(item, 'status')
      return status === 'active'
        ? `${character(item)} is active again in ${where(item)}`
        : `${character(item)} is now ${status ?? 'inactive'} in ${where(item)}`
    },
    route: campaignRoute('party'),
  },
  sheet_shared: {
    sentence: (item) => `${who(item)} shared the sheet of ${character(item)} with ${where(item)}`,
    route: campaignRoute('party'),
  },
  // Phase 3: adventures.
  adventure_created_main: {
    sentence: (item) => `${who(item)} started the main adventure ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_invited: {
    sentence: (item) => `You are invited to the adventure ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_proposal_pending: {
    sentence: (item) => `${character(item)} was proposed for ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_invitation_answered: {
    sentence: (item) =>
      `${character(item)} ${item.payload.accepted === true ? 'joined' : 'declined'} ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_participant_left: {
    sentence: (item) => `${character(item)} left ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_share_requested: {
    sentence: (item) => `${who(item)} wants to share ${adventure(item)} with the party`,
    route: campaignRoute('adventures'),
  },
  adventure_shared: {
    sentence: (item) => `${who(item)} shared ${adventure(item)} with the party`,
    route: campaignRoute('adventures'),
  },
  adventure_archived: {
    sentence: (item) =>
      `${who(item)} ${item.payload.archived === false ? 'restored' : 'archived'} ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_status_changed: {
    sentence: (item) => {
      const status = text(item, 'status')
      return status
        ? `${who(item)} marked ${adventure(item)} ${status.replaceAll('_', ' ')}`
        : `${who(item)} changed the status of ${adventure(item)}`
    },
    route: campaignRoute('adventures'),
  },
  adventure_details_edited: {
    sentence: (item) =>
      item.group_count > 1
        ? `${adventure(item)} was edited ${item.group_count} times`
        : `${who(item)} edited ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_objective_added: {
    sentence: (item) =>
      item.group_count > 1
        ? `${item.group_count} objectives were added to ${adventure(item)}`
        : `${who(item)} added an objective to ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_objective_completed: {
    sentence: (item) =>
      `${who(item)} ${item.payload.done === false ? 'reopened' : 'completed'} an objective of ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  adventure_update_posted: {
    sentence: (item) => `${who(item)} posted an update to ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
  // Phase 4: notes, NPCs, and crafting.
  note_shared: {
    sentence: (item) =>
      item.group_count > 1
        ? `${who(item)} shared ${item.group_count} notes with ${where(item)}`
        : `${who(item)} shared the note “${text(item, 'title') ?? 'Untitled'}” with ${where(item)}`,
    route: campaignRoute('notes'),
  },
  note_edited: {
    sentence: (item) =>
      item.group_count > 1
        ? `The shared note “${text(item, 'title') ?? 'Untitled'}” was edited ${item.group_count} times`
        : `${who(item)} edited the shared note “${text(item, 'title') ?? 'Untitled'}”`,
    route: campaignRoute('notes'),
  },
  npc_shared: {
    sentence: (item) =>
      item.group_count > 1
        ? `${who(item)} shared ${item.group_count} NPCs with ${where(item)}`
        : `${who(item)} shared ${text(item, 'name') ?? 'an NPC'} with ${where(item)}`,
    route: campaignRoute('notes'),
  },
  npc_edited: {
    sentence: (item) =>
      item.group_count > 1
        ? `${text(item, 'name') ?? 'A shared NPC'} was edited ${item.group_count} times`
        : `${who(item)} edited ${text(item, 'name') ?? 'a shared NPC'}`,
    route: campaignRoute('notes'),
  },
  visions_revealed: {
    sentence: (item) => {
      const visions = Number(item.payload.visions) || 0
      const fragments = Number(item.payload.fragments) || 0
      const parts = [
        visions > 0 ? `${visions} new ${visions === 1 ? 'vision' : 'visions'}` : null,
        fragments > 0 ? `${fragments} new ${fragments === 1 ? 'fragment' : 'fragments'}` : null,
      ].filter(Boolean)
      return parts.length > 0
        ? `The rest brought ${parts.join(' and ')} to your characters in ${where(item)}`
        : `The rest left your visions unchanged in ${where(item)}`
    },
    route: campaignRoute('visions'),
  },
  crafting_library_changed: {
    sentence: (item) =>
      `${who(item)} ${item.payload.enabled === false ? 'turned off' : 'turned on'} a crafting library in ${where(item)}`,
    route: campaignRoute('visions'),
  },
  adventure_handoff_attached: {
    sentence: (item) => `${who(item)} brought session notes into ${adventure(item)}`,
    route: campaignRoute('adventures'),
  },
} satisfies Record<string, KindCopy>

export type InboxKind = keyof typeof inboxKinds

/**
 * Kinds that record a pending request. The request itself is shown under "Needs you", so while it
 * waits its row would only say the same thing twice.
 */
const requestKinds: ReadonlySet<string> = new Set([
  'campaign_invited',
  'adventure_invited',
  'adventure_proposal_pending',
  'adventure_share_requested',
])
export const isRequestKind = (kind: string) => requestKinds.has(kind)

const copyFor = (kind: string): KindCopy | null =>
  Object.hasOwn(inboxKinds, kind) ? inboxKinds[kind as InboxKind] : null

/** A kind this build does not know (a newer migration) still reads sensibly. */
export function activitySentence(item: ActivityItem) {
  return copyFor(item.kind)?.sentence(item) ?? `Something happened in ${where(item)}`
}

export function activityRoute(item: ActivityItem) {
  return copyFor(item.kind)?.route(item) ?? null
}
