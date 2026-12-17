export type CampaignRole = 'owner' | 'member'

export type CampaignRecord = {
  id: string
  owner_id: string
  name: string
  description: string | null
  created_at: string
  updated_at: string
}

export type CampaignListItem = CampaignRecord & { role: CampaignRole }

export type CampaignRosterMember = {
  profile_id: string
  role: CampaignRole
  username: string | null
  /**
   * The name of the player's active character in this campaign, filled in on the client from
   * the campaign's characters. Players are named by their character; null reads as a Lost Soul.
   */
  character_name?: string | null
}

export type CampaignInput = {
  name: string
  description: string | null
}
