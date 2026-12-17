import type { CampaignRosterMember } from './campaignTypes'

/** What a player without an active character in the campaign is called. */
export const lostSoulName = 'Lost Soul'

/** How a player is named across the campaign: by their active character, or as a Lost Soul. */
export function memberName(member: Pick<CampaignRosterMember, 'character_name'>) {
  return member.character_name || lostSoulName
}

/** The username shown beside a player's name so players stay distinguishable. */
export function memberHandle(member: Pick<CampaignRosterMember, 'username' | 'character_name'>) {
  return member.username && member.username !== member.character_name ? member.username : null
}

export function memberLabel(member: Pick<CampaignRosterMember, 'username' | 'character_name'>) {
  const name = memberName(member)
  const handle = memberHandle(member)
  return handle ? `${name} (${handle})` : name
}

/** Names each roster member for their active character, from `characterNames` (owner → name). */
export function withCharacterNames<Member extends Pick<CampaignRosterMember, 'profile_id'>>(
  roster: readonly Member[],
  characterNames: ReadonlyMap<string, string>,
) {
  return roster.map((member) => ({
    ...member,
    character_name: characterNames.get(member.profile_id) ?? null,
  }))
}
