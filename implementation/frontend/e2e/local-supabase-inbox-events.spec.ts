import { expect, test } from '@playwright/test'
import { localDatabaseQuery } from './support/localSupabase.ts'
import {
  cleanup,
  createCampaign,
  invite,
  newPlayers,
  rpcError,
  rpcOk,
  type Player,
} from './support/localPlayers.ts'

// M05 Phases 2 to 5: every notification kind of the catalogue (docs/in-progress/M05-Inbox.md §2),
// table-driven against the real local stack. Each case does one thing and asserts exactly who
// receives what: the actor never, an outsider never, and nobody anything they could not read.

type Row = {
  id: string
  kind: string
  campaign_id: string | null
  subject_type: string
  actor_id: string | null
  payload: Record<string, unknown>
  group_count: number
  read_at: string | null
}

async function rowsOf(player: Player): Promise<Row[]> {
  const { data, error } = await player.client
    .from('notifications')
    .select('id, kind, campaign_id, subject_type, actor_id, payload, group_count, read_at')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
  expect(error).toBeNull()
  return data as Row[]
}

type Scene = {
  players: Record<string, Player>
  campaignId: string
  ids: string[]
  /** Rows each player had at the last `next`, so a case sees only what it caused. */
  seen: Map<string, Set<string>>
}

/** An owner and the members `a`, `b`, `c` (all joined), plus `out` and `late`, who are not. */
async function newScene(): Promise<Scene> {
  const { players } = await newPlayers(['owner', 'a', 'b', 'c', 'out', 'late'])
  const campaignId = await createCampaign(players.owner, 'Lantern Vale')
  for (const name of ['a', 'b', 'c']) await invite(players.owner, campaignId, players[name])
  const scene: Scene = { players, campaignId, ids: [campaignId], seen: new Map() }
  await arm(scene)
  return scene
}

async function arm(scene: Scene) {
  for (const [name, player] of Object.entries(scene.players)) {
    scene.seen.set(name, new Set((await rowsOf(player)).map((row) => row.id)))
  }
}

/** The rows that appeared for this player since the last call. */
async function next(scene: Scene, name: string) {
  const seen = scene.seen.get(name)!
  const fresh = (await rowsOf(scene.players[name])).filter((row) => !seen.has(row.id))
  for (const row of fresh) seen.add(row.id)
  return fresh
}

/** Asserts every player's new kinds, in any order. Players not listed receive nothing. */
async function expectDelivery(scene: Scene, expected: Record<string, string[]>) {
  for (const name of Object.keys(scene.players)) {
    const kinds = (await next(scene, name)).map((row) => row.kind).sort()
    expect(kinds, name).toEqual([...(expected[name] ?? [])].sort())
  }
}

const finish = (scene: Scene) => cleanup(scene.players, scene.ids)

async function character(player: Player, campaignId: string, name: string, inParty = false) {
  const { data, error } = await player.client.rpc('create_character', {
    p_campaign_id: campaignId,
    p_name: name,
    p_in_party: inParty,
  })
  expect(error?.message ?? null).toBeNull()
  return data as string
}

async function adventure(
  player: Player,
  campaignId: string,
  type: 'main' | 'side' | 'personal',
  title: string,
  characterId?: string,
) {
  const { data, error } = await player.client.rpc('create_adventure', {
    p_campaign_id: campaignId,
    p_type: type,
    p_title: title,
    p_character_id: characterId ?? null,
  })
  expect(error?.message ?? null).toBeNull()
  return data as string
}

const propose = (player: Player, adventureId: string, characterId: string) =>
  player.client.rpc('propose_adventure_participant', {
    p_adventure_id: adventureId,
    p_character_id: characterId,
  })

async function participantId(player: Player, adventureId: string, profileId: string) {
  const { data, error } = await player.client
    .from('adventure_participants')
    .select('id')
    .eq('adventure_id', adventureId)
    .eq('profile_id', profileId)
    .single()
  expect(error).toBeNull()
  return data!.id as string
}

// --- Catalogue ---------------------------------------------------------------------------------

test.describe('catalogue', () => {
  test('every kind is in a known category and mutes cover only mutable categories', () => {
    expect(
      localDatabaseQuery(
        `select count(*) from public.notification_kinds
         where category not in ('request', 'campaign', 'party', 'adventures', 'notes', 'crafting');`,
        {},
      ),
    ).toBe('0')
    expect(
      localDatabaseQuery(
        `select string_agg(kind, ',' order by kind) from public.notification_kinds where not mutable;`,
        {},
      ),
    ).toBe('campaign_deleted,member_removed,ownership_transferred')
    expect(
      localDatabaseQuery(
        `select string_agg(kind, ',' order by kind) from public.notification_kinds
         where category = 'request';`,
        {},
      ),
    ).toBe(
      'adventure_invited,adventure_proposal_pending,adventure_share_requested,campaign_invited',
    )
    expect(localDatabaseQuery(`select count(*) from public.notification_kinds;`, {})).toBe('39')
  })
})

// --- Phase 2: campaign and membership ------------------------------------------------------------

test.describe('campaign and membership events', () => {
  test('A2: an answered invitation goes to the inviter only; A4 follows an acceptance', async () => {
    const scene = await newScene()
    const { owner, out } = scene.players
    try {
      const send = () =>
        owner.client.rpc('send_campaign_invitation', {
          p_campaign_id: scene.campaignId,
          p_username: out.username,
        })
      await rpcOk(send())
      await expectDelivery(scene, { out: ['campaign_invited'] })

      const { data } = await out.client.rpc('list_my_campaign_invitations')
      await rpcOk(
        out.client.rpc('respond_to_campaign_invitation', {
          p_invitation_id: (data as { id: string }[])[0].id,
          p_accept: false,
        }),
      )
      await expectDelivery(scene, { owner: ['campaign_invitation_answered'] })

      await rpcOk(send())
      await expectDelivery(scene, { out: ['campaign_invited'] })
      const again = await out.client.rpc('list_my_campaign_invitations')
      await rpcOk(
        out.client.rpc('respond_to_campaign_invitation', {
          p_invitation_id: (again.data as { id: string }[])[0].id,
          p_accept: true,
        }),
      )
      await expectDelivery(scene, {
        owner: ['campaign_invitation_answered', 'member_joined'],
        a: ['member_joined'],
        b: ['member_joined'],
        c: ['member_joined'],
      })
    } finally {
      await finish(scene)
    }
  })

  test('A3: a cancelled invitation goes to the recipient, outside any campaign', async () => {
    const scene = await newScene()
    const { owner, late } = scene.players
    try {
      await rpcOk(
        owner.client.rpc('send_campaign_invitation', {
          p_campaign_id: scene.campaignId,
          p_username: late.username,
        }),
      )
      await next(scene, 'late')
      const { data } = await late.client.rpc('list_my_campaign_invitations')
      await rpcOk(
        owner.client.rpc('cancel_campaign_invitation', {
          p_invitation_id: (data as { id: string }[])[0].id,
        }),
      )
      const [row] = await next(scene, 'late')
      expect(row).toMatchObject({ kind: 'campaign_invitation_cancelled', campaign_id: null })
      expect(row.payload).toMatchObject({ campaign_name: 'Lantern Vale' })
      await expectDelivery(scene, {})
    } finally {
      await finish(scene)
    }
  })

  test('A5: leaving goes to the remaining members; the one who left sees nothing of it', async () => {
    const scene = await newScene()
    try {
      await rpcOk(scene.players.a.client.rpc('leave_campaign', { p_campaign_id: scene.campaignId }))
      await expectDelivery(scene, {
        owner: ['member_left'],
        b: ['member_left'],
        c: ['member_left'],
      })
    } finally {
      await finish(scene)
    }
  })

  test('A6: removal tells the removed player, still visible after leaving, and the others', async () => {
    const scene = await newScene()
    const { owner, a } = scene.players
    try {
      await rpcOk(
        owner.client.rpc('remove_campaign_member', {
          p_campaign_id: scene.campaignId,
          p_profile_id: a.id,
        }),
      )
      await expectDelivery(scene, { a: ['member_removed'], b: ['member_left'], c: ['member_left'] })
      // N6: a departed member sees only the notice that tells them.
      const rows = await rowsOf(a)
      expect(
        rows.filter((row) => row.campaign_id === scene.campaignId).map((row) => row.kind),
      ).toEqual(['member_removed'])
      expect(rows.find((row) => row.kind === 'member_removed')!.payload).toMatchObject({
        campaign_name: 'Lantern Vale',
      })
    } finally {
      await finish(scene)
    }
  })

  test('A7: an ownership transfer goes to every member but the old owner', async () => {
    const scene = await newScene()
    const { owner, a } = scene.players
    try {
      await rpcOk(
        owner.client.rpc('transfer_campaign_ownership', {
          p_campaign_id: scene.campaignId,
          p_profile_id: a.id,
        }),
      )
      await expectDelivery(scene, {
        a: ['ownership_transferred'],
        b: ['ownership_transferred'],
        c: ['ownership_transferred'],
      })
    } finally {
      await finish(scene)
    }
  })

  test('A8: a rename goes to the members, with the old and new names', async () => {
    const scene = await newScene()
    try {
      const { error } = await scene.players.owner.client
        .from('campaigns')
        .update({ name: 'Lantern Vale II' })
        .eq('id', scene.campaignId)
      expect(error).toBeNull()
      await expectDelivery(scene, {
        a: ['campaign_renamed'],
        b: ['campaign_renamed'],
        c: ['campaign_renamed'],
      })
      expect((await rowsOf(scene.players.a)).at(-1)!.payload).toMatchObject({
        old_name: 'Lantern Vale',
        campaign_name: 'Lantern Vale II',
      })
    } finally {
      await finish(scene)
    }
  })

  test('A9: deleting a campaign tells every member once, outside the campaign, with no departures', async () => {
    const scene = await newScene()
    try {
      const { error } = await scene.players.owner.client
        .from('campaigns')
        .delete()
        .eq('id', scene.campaignId)
      expect(error).toBeNull()
      await expectDelivery(scene, {
        a: ['campaign_deleted'],
        b: ['campaign_deleted'],
        c: ['campaign_deleted'],
      })
      const [row] = (await rowsOf(scene.players.b)).filter((r) => r.kind === 'campaign_deleted')
      expect(row.campaign_id).toBeNull()
      expect(row.payload).toMatchObject({ campaign_name: 'Lantern Vale' })
    } finally {
      await finish(scene)
    }
  })

  test('A10, A11, A12: the overview speaks only when something worth telling changed', async () => {
    const scene = await newScene()
    const { owner } = scene.players
    const everyone = (kinds: string[]) => ({ a: kinds, b: kinds, c: kinds })
    try {
      const table = owner.client.from('campaign_overviews')
      // The first save creates the row; an empty announcement and no dates say nothing.
      expect((await table.insert({ campaign_id: scene.campaignId })).error).toBeNull()
      await expectDelivery(scene, {})

      const write = async (values: Record<string, unknown>) => {
        const { error } = await owner.client
          .from('campaign_overviews')
          .update(values)
          .eq('campaign_id', scene.campaignId)
        expect(error).toBeNull()
      }

      await write({ announcement: 'The bridge is out' })
      await expectDelivery(scene, everyone(['overview_announcement']))
      await write({ announcement: '' })
      await expectDelivery(scene, {})

      await write({ location: 'Saltmere' })
      await write({ chapter: 'Chapter 2' })
      // Grouped into one unread row per member, newest wins.
      await expectDelivery(scene, everyone(['overview_updated']))
      const grouped = (await rowsOf(scene.players.a)).filter(
        (row) => row.kind === 'overview_updated',
      )
      expect(grouped).toHaveLength(1)
      expect(grouped[0].group_count).toBe(2)

      // Fields that are not part of the story (rules, house rules) say nothing.
      await write({ ruleset: '5e', house_rules: 'None' })
      await expectDelivery(scene, {})

      const when = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString()
      await write({ next_session_at: when })
      await expectDelivery(scene, everyone(['next_session_scheduled']))
      await write({ next_session_note: 'Bring snacks' })
      await expectDelivery(scene, everyone(['next_session_scheduled']))
      await write({ next_session_at: null, next_session_note: '' })
      await expectDelivery(scene, {})
    } finally {
      await finish(scene)
    }
  })

  test('A14: a changed look reaches the other members and groups; an unchanged one says nothing', async () => {
    const scene = await newScene()
    const { a } = scene.players
    const look = { p_cloak: 3, p_skin: 2, p_headwear: 'hood', p_pack: 'quiver' }
    const save = (overrides: Record<string, unknown> = {}) =>
      a.client.rpc('set_campaign_appearance', {
        p_campaign_id: scene.campaignId,
        ...look,
        ...overrides,
      } as never)
    try {
      await rpcOk(save())
      await expectDelivery(scene, {
        owner: ['camp_appearance_changed'],
        b: ['camp_appearance_changed'],
        c: ['camp_appearance_changed'],
      })
      await rpcOk(save())
      await expectDelivery(scene, {})
      await rpcOk(save({ p_cloak: 4 }))
      await expectDelivery(scene, {})
      const rows = (await rowsOf(scene.players.owner)).filter(
        (row) => row.kind === 'camp_appearance_changed',
      )
      expect(rows).toHaveLength(1)
      expect(rows[0].group_count).toBe(2)
    } finally {
      await finish(scene)
    }
  })
})

// --- Phase 3: party and characters -------------------------------------------------------------------

test.describe('party and character events', () => {
  test('A15 to A18: party membership, status, and a shared sheet reach the members', async () => {
    const scene = await newScene()
    const { a } = scene.players
    const others = ['owner', 'b', 'c']
    const toOthers = (kind: string) => Object.fromEntries(others.map((name) => [name, [kind]]))
    try {
      const hero = await character(a, scene.campaignId, 'Mira the Bold', true)
      await expectDelivery(scene, toOthers('character_joined_party'))

      await rpcOk(
        a.client.rpc('set_character_in_party', { p_character_id: hero, p_in_party: false }),
      )
      await expectDelivery(scene, toOthers('character_left_party'))
      await rpcOk(
        a.client.rpc('set_character_in_party', { p_character_id: hero, p_in_party: true }),
      )
      await expectDelivery(scene, toOthers('character_joined_party'))
      await rpcOk(
        a.client.rpc('set_character_in_party', { p_character_id: hero, p_in_party: true }),
      )
      await expectDelivery(scene, {})

      // Retiring also leaves the party, but is reported once, as the status change.
      await rpcOk(
        a.client.rpc('set_character_status', { p_character_id: hero, p_status: 'retired' }),
      )
      await expectDelivery(scene, toOthers('character_status_changed'))
      const [status] = (await rowsOf(scene.players.b)).slice(-1)
      expect(status.payload).toMatchObject({ character_name: 'Mira the Bold', status: 'retired' })
      await rpcOk(
        a.client.rpc('set_character_status', { p_character_id: hero, p_status: 'active' }),
      )
      await expectDelivery(scene, toOthers('character_status_changed'))

      const { error } = await a.client
        .from('characters')
        .update({ sheet_visibility: 'campaign' })
        .eq('id', hero)
      expect(error).toBeNull()
      await expectDelivery(scene, toOthers('sheet_shared'))
      // The payload names the character and nothing of the sheet.
      expect(Object.keys((await rowsOf(scene.players.b)).at(-1)!.payload).sort()).toEqual([
        'actor_name',
        'character_name',
      ])
      await a.client.from('characters').update({ sheet_visibility: 'private' }).eq('id', hero)
      await expectDelivery(scene, {})

      // A character made inactive by leaving the campaign is reported by member_left only.
      await rpcOk(
        a.client.rpc('set_character_in_party', { p_character_id: hero, p_in_party: true }),
      )
      await next(scene, 'owner')
      await next(scene, 'b')
      await next(scene, 'c')
      await rpcOk(a.client.rpc('leave_campaign', { p_campaign_id: scene.campaignId }))
      await expectDelivery(scene, {
        owner: ['member_left'],
        b: ['member_left'],
        c: ['member_left'],
      })
    } finally {
      await finish(scene)
    }
  })

  test('a player who is not a member never hears about characters', async () => {
    const scene = await newScene()
    try {
      await character(scene.players.a, scene.campaignId, 'Hidden', true)
      expect(await rowsOf(scene.players.out)).toEqual([])
      expect(await rowsOf(scene.players.late)).toEqual([])
    } finally {
      await finish(scene)
    }
  })
})

// --- Phase 3: adventures ------------------------------------------------------------------------

test.describe('adventure events', () => {
  test('A19: a main adventure reaches every member but its creator', async () => {
    const scene = await newScene()
    try {
      await adventure(scene.players.owner, scene.campaignId, 'main', 'The Long Road')
      await expectDelivery(scene, {
        a: ['adventure_created_main'],
        b: ['adventure_created_main'],
        c: ['adventure_created_main'],
      })
    } finally {
      await finish(scene)
    }
  })

  test('A20 to A24: proposal, approval, invitation, answer, leaving, and consent', async () => {
    const scene = await newScene()
    const { owner, a, b, c } = scene.players
    try {
      const ca = await character(a, scene.campaignId, 'A hero', true)
      const cb = await character(b, scene.campaignId, 'B hero', true)
      const cc = await character(c, scene.campaignId, 'C hero', true)
      const co = await character(owner, scene.campaignId, 'O hero', false)
      await next(scene, 'owner')
      for (const name of ['a', 'b', 'c']) await next(scene, name)

      const side = await adventure(a, scene.campaignId, 'side', 'The Quiet Vault', ca)
      // A single participant approves by proposing: the invitation goes out at once.
      await rpcOk(propose(a, side, cb))
      await expectDelivery(scene, { b: ['adventure_invited'] })
      const bRow = await participantId(a, side, b.id)
      await rpcOk(
        b.client.rpc('respond_to_adventure_invitation', {
          p_participant_id: bRow,
          p_accept: true,
          p_keep_shared: false,
        }),
      )
      await expectDelivery(scene, { a: ['adventure_invitation_answered'] })

      // Two participants: the third needs both to approve before they are invited.
      await rpcOk(propose(a, side, cc))
      await expectDelivery(scene, { b: ['adventure_proposal_pending'] })
      const cRow = await participantId(a, side, c.id)
      await rpcOk(b.client.rpc('approve_adventure_participant', { p_participant_id: cRow }))
      await expectDelivery(scene, { c: ['adventure_invited'] })
      await rpcOk(
        c.client.rpc('respond_to_adventure_invitation', {
          p_participant_id: cRow,
          p_accept: false,
          p_keep_shared: false,
        }),
      )
      await expectDelivery(scene, {
        a: ['adventure_invitation_answered'],
        b: ['adventure_invitation_answered'],
      })

      // The first consent asks the others; a later one is an answer, not a request.
      await rpcOk(
        a.client.rpc('set_adventure_share_consent', { p_adventure_id: side, p_consent: true }),
      )
      await expectDelivery(scene, { b: ['adventure_share_requested'] })
      // Everyone consented, so the adventure is now readable by the party. The party members who
      // were not in it learn of it; its participants do not.
      await rpcOk(
        b.client.rpc('set_adventure_share_consent', { p_adventure_id: side, p_consent: true }),
      )
      await expectDelivery(scene, { c: ['adventure_shared'] })

      // Leaving reaches the remaining participant.
      await rpcOk(b.client.rpc('leave_adventure', { p_adventure_id: side }))
      await expectDelivery(scene, { a: ['adventure_participant_left'] })

      // The owner has a character outside the party and is no participant: nothing, ever.
      expect((await rowsOf(owner)).filter((row) => row.kind.startsWith('adventure_'))).toEqual([])
      void co
    } finally {
      await finish(scene)
    }
  })

  test('A26 to A31: activity reaches the readers at that moment, and archiving narrows them', async () => {
    const scene = await newScene()
    const { owner, a, b, c } = scene.players
    try {
      const ca = await character(a, scene.campaignId, 'A hero', true)
      const cb = await character(b, scene.campaignId, 'B hero', true)
      await character(c, scene.campaignId, 'C hero', true)
      const side = await adventure(a, scene.campaignId, 'side', 'The Quiet Vault', ca)
      await rpcOk(propose(a, side, cb))
      await rpcOk(
        b.client.rpc('respond_to_adventure_invitation', {
          p_participant_id: await participantId(a, side, b.id),
          p_accept: true,
          p_keep_shared: false,
        }),
      )
      // While private, only the two participants are readers.
      await arm(scene)

      const edit = (values: Record<string, unknown>) =>
        a.client.from('adventures').update(values).eq('id', side)
      expect((await edit({ status: 'in_progress' })).error).toBeNull()
      await expectDelivery(scene, { b: ['adventure_status_changed'] })

      expect((await edit({ title: 'The Loud Vault' })).error).toBeNull()
      expect((await edit({ next_step: 'Find the key' })).error).toBeNull()
      await expectDelivery(scene, { b: ['adventure_details_edited'] })
      const edited = (await rowsOf(b)).filter((row) => row.kind === 'adventure_details_edited')
      expect(edited).toHaveLength(1)
      expect(edited[0].group_count).toBe(2)

      const objective = await a.client
        .from('adventure_objectives')
        .insert({ adventure_id: side, title: 'Open the door' })
        .select('id')
        .single()
      expect(objective.error).toBeNull()
      await a.client.from('adventure_objectives').insert({ adventure_id: side, title: 'Close it' })
      await expectDelivery(scene, { b: ['adventure_objective_added'] })
      expect(
        (await rowsOf(b)).find((row) => row.kind === 'adventure_objective_added')!.group_count,
      ).toBe(2)

      await a.client
        .from('adventure_objectives')
        .update({ done: true })
        .eq('id', objective.data!.id)
      await expectDelivery(scene, { b: ['adventure_objective_completed'] })
      await a.client
        .from('adventure_objectives')
        .update({ done: false })
        .eq('id', objective.data!.id)
      await expectDelivery(scene, { b: ['adventure_objective_completed'] })

      const posted = await a.client
        .from('adventure_updates')
        .insert({ adventure_id: side, body: 'We found a door.' })
      expect(posted.error).toBeNull()
      await expectDelivery(scene, { b: ['adventure_update_posted'] })
      // A progress update's text is never copied into a notification.
      expect(
        JSON.stringify((await rowsOf(b)).find((row) => row.kind === 'adventure_update_posted')),
      ).not.toContain('We found a door')

      // Archiving reaches the readers who can still see it, restoring the same.
      expect((await edit({ archived_at: new Date().toISOString() })).error).toBeNull()
      await expectDelivery(scene, { b: ['adventure_archived'] })
      expect((await edit({ archived_at: null })).error).toBeNull()
      await expectDelivery(scene, { b: ['adventure_archived'] })

      // The owner and the third party member could read none of it.
      expect((await rowsOf(owner)).filter((row) => row.kind.startsWith('adventure_'))).toEqual([])
      expect((await rowsOf(c)).filter((row) => row.kind.startsWith('adventure_'))).toEqual([])
    } finally {
      await finish(scene)
    }
  })

  test('a shared adventure’s activity also reaches the party, and no one outside it', async () => {
    const scene = await newScene()
    const { owner, a, b, c } = scene.players
    try {
      const ca = await character(a, scene.campaignId, 'A hero', true)
      const cb = await character(b, scene.campaignId, 'B hero', true)
      await character(c, scene.campaignId, 'C hero', true)
      await character(owner, scene.campaignId, 'O hero', false)
      const side = await adventure(a, scene.campaignId, 'side', 'Open Secret', ca)
      await rpcOk(propose(a, side, cb))
      await rpcOk(
        b.client.rpc('respond_to_adventure_invitation', {
          p_participant_id: await participantId(a, side, b.id),
          p_accept: true,
          p_keep_shared: false,
        }),
      )
      await rpcOk(
        a.client.rpc('set_adventure_share_consent', { p_adventure_id: side, p_consent: true }),
      )
      await rpcOk(
        b.client.rpc('set_adventure_share_consent', { p_adventure_id: side, p_consent: true }),
      )
      await arm(scene)

      expect(
        (await a.client.from('adventures').update({ status: 'completed' }).eq('id', side)).error,
      ).toBeNull()
      await expectDelivery(scene, {
        b: ['adventure_status_changed'],
        c: ['adventure_status_changed'],
      })
    } finally {
      await finish(scene)
    }
  })

  test('private adventure activity never reaches a non-participant', async () => {
    const scene = await newScene()
    const { a } = scene.players
    try {
      const ca = await character(a, scene.campaignId, 'A hero', true)
      for (const name of ['b', 'c'])
        await character(scene.players[name], scene.campaignId, name, true)
      const personal = await adventure(a, scene.campaignId, 'personal', 'My secret', ca)
      await arm(scene)
      await a.client
        .from('adventures')
        .update({ status: 'in_progress', title: 'Still secret' })
        .eq('id', personal)
      await a.client.from('adventure_objectives').insert({ adventure_id: personal, title: 'Hide' })
      await a.client.from('adventure_updates').insert({ adventure_id: personal, body: 'Quiet.' })
      await expectDelivery(scene, {})
    } finally {
      await finish(scene)
    }
  })

  test('A32: a handoff reports once, and one that creates an adventure only as that adventure', async () => {
    const scene = await newScene()
    const { owner, a, b } = scene.players
    try {
      // Attach to a main adventure: every member reads it, so each hears exactly once.
      const main = await adventure(owner, scene.campaignId, 'main', 'The Long Road')
      await arm(scene)
      const adventureRow = await owner.client
        .from('adventures')
        .select('updated_at')
        .eq('id', main)
        .single()
      const attach = await owner.client.rpc('attach_adventure_handoff', {
        p_adventure_id: main,
        p_expected: {
          adventure_updated_at: adventureRow.data!.updated_at,
          objectives: {},
        } as never,
        p_changes: {
          details: { title: 'The Longer Road', status: 'in_progress' },
          objectives: { add: ['Reach the ford', 'Cross it'] },
          update: 'We reached the ford.',
        } as never,
        p_source_text: '# Session 4\nWe reached the ford.',
      })
      expect(attach.error?.message ?? null).toBeNull()
      await expectDelivery(scene, {
        a: ['adventure_handoff_attached'],
        b: ['adventure_handoff_attached'],
        c: ['adventure_handoff_attached'],
      })

      // Creating a main adventure from a handoff is the new adventure, nothing more.
      const created = await owner.client.rpc('create_adventure_from_handoff', {
        p_campaign_id: scene.campaignId,
        p_type: 'main',
        p_character_id: null as never,
        p_changes: {
          details: { title: 'The Far Shore', status: 'in_progress' },
          objectives: { add: ['Find a boat'] },
          update: 'It begins.',
        } as never,
        p_source_text: 'Notes from the far shore.',
      })
      expect(created.error?.message ?? null).toBeNull()
      await expectDelivery(scene, {
        a: ['adventure_created_main'],
        b: ['adventure_created_main'],
        c: ['adventure_created_main'],
      })
      void a
      void b
    } finally {
      await finish(scene)
    }
  })

  test('N5: adventure_reader_ids agrees with visible_adventure_ids for every account and adventure', async () => {
    const scene = await newScene()
    const { owner, a, b, c } = scene.players
    try {
      const ca = await character(a, scene.campaignId, 'A hero', true)
      const cb = await character(b, scene.campaignId, 'B hero', true)
      await character(c, scene.campaignId, 'C hero', true)
      await character(owner, scene.campaignId, 'O hero', false)
      const main = await adventure(owner, scene.campaignId, 'main', 'Main')
      await adventure(owner, scene.campaignId, 'main', 'Archived main')
      const side = await adventure(a, scene.campaignId, 'side', 'Side', ca)
      await adventure(a, scene.campaignId, 'personal', 'Personal', ca)
      await rpcOk(propose(a, side, cb))
      await rpcOk(
        b.client.rpc('respond_to_adventure_invitation', {
          p_participant_id: await participantId(a, side, b.id),
          p_accept: true,
          p_keep_shared: false,
        }),
      )
      await rpcOk(
        a.client.rpc('set_adventure_share_consent', { p_adventure_id: side, p_consent: true }),
      )
      await rpcOk(
        b.client.rpc('set_adventure_share_consent', { p_adventure_id: side, p_consent: true }),
      )
      const archivedMain = await owner.client
        .from('adventures')
        .select('id')
        .eq('title', 'Archived main')
        .single()
      await owner.client
        .from('adventures')
        .update({ archived_at: new Date().toISOString() })
        .eq('id', archivedMain.data!.id)
      void main

      const out = localDatabaseQuery(
        `create temp table m5_check (profile uuid, adventure uuid, reader boolean, visible boolean);
         do $$
         declare v record;
         begin
           for v in
             select p.id as profile, a.id as adventure
             from public.profiles as p
             cross join public.adventures as a
             where a.campaign_id = '${scene.campaignId}'
               and p.id in (${Object.values(scene.players)
                 .map((player) => `'${player.id}'`)
                 .join(', ')})
           loop
             perform set_config('request.jwt.claim.sub', v.profile::text, true);
             insert into m5_check values (
               v.profile,
               v.adventure,
               exists (select 1 from private.adventure_reader_ids(v.adventure) as r where r = v.profile),
               v.adventure in (select private.visible_adventure_ids())
             );
           end loop;
         end $$;
         select 'checked:' || count(*) || ' disagree:' || count(*) filter (where reader <> visible)
                || ' readers:' || count(*) filter (where reader)
         from m5_check;`,
        {},
      )
      const line = out.split('\n').pop()!
      expect(line).toMatch(/^checked:\d+ disagree:0 readers:\d+$/)
      expect(Number(line.match(/checked:(\d+)/)![1])).toBeGreaterThan(20)
      expect(Number(line.match(/readers:(\d+)/)![1])).toBeGreaterThan(5)
    } finally {
      await finish(scene)
    }
  })
})

// --- Phase 4: notes, NPCs, crafting ------------------------------------------------------------

test.describe('notes, NPC, and crafting events', () => {
  const toOthers = (kind: string) => ({ owner: [kind], b: [kind], c: [kind] })

  test('A33, A34: only shared notes notify; a share is announced, edits are grouped', async () => {
    const scene = await newScene()
    const { a } = scene.players
    try {
      const add = (extra: Record<string, unknown>) =>
        a.client
          .from('notes')
          .insert({ campaign_id: scene.campaignId, title: 'Plans', body: 'x', ...extra })
          .select('id')
          .single()

      const secret = await add({ visibility: 'private' })
      expect(secret.error).toBeNull()
      await a.client.from('notes').update({ body: 'edited privately' }).eq('id', secret.data!.id)
      await expectDelivery(scene, {})

      // Turning it shared announces it as shared, not as an edit.
      await a.client.from('notes').update({ visibility: 'campaign' }).eq('id', secret.data!.id)
      await expectDelivery(scene, toOthers('note_shared'))
      expect((await rowsOf(scene.players.b)).at(-1)!.payload).toMatchObject({ title: 'Plans' })

      await a.client.from('notes').update({ body: 'one' }).eq('id', secret.data!.id)
      await a.client.from('notes').update({ body: 'two' }).eq('id', secret.data!.id)
      await expectDelivery(scene, toOthers('note_edited'))
      const edits = (await rowsOf(scene.players.b)).filter((row) => row.kind === 'note_edited')
      expect(edits).toHaveLength(1)
      expect(edits[0].group_count).toBe(2)

      // A second shared note by the same author folds into the first announcement.
      const second = await add({ visibility: 'campaign', title: 'More plans' })
      expect(second.error).toBeNull()
      await expectDelivery(scene, {})
      const shares = (await rowsOf(scene.players.b)).filter((row) => row.kind === 'note_shared')
      expect(shares).toHaveLength(1)
      expect(shares[0].group_count).toBe(2)

      // Turning it private again, or editing the private copy, says nothing.
      await a.client.from('notes').update({ visibility: 'private' }).eq('id', secret.data!.id)
      await a.client.from('notes').update({ body: 'again' }).eq('id', secret.data!.id)
      await expectDelivery(scene, {})
      expect(await rowsOf(scene.players.out)).toEqual([])
    } finally {
      await finish(scene)
    }
  })

  test('A35, A36: NPCs follow the same rules', async () => {
    const scene = await newScene()
    const { a } = scene.players
    try {
      const npc = await a.client
        .from('npcs')
        .insert({ campaign_id: scene.campaignId, name: 'Old Berta', visibility: 'private' })
        .select('id')
        .single()
      expect(npc.error).toBeNull()
      await expectDelivery(scene, {})
      await a.client.from('npcs').update({ visibility: 'campaign' }).eq('id', npc.data!.id)
      await expectDelivery(scene, toOthers('npc_shared'))
      await a.client.from('npcs').update({ role: 'Innkeeper' }).eq('id', npc.data!.id)
      await expectDelivery(scene, toOthers('npc_edited'))
      await a.client.from('npcs').update({ visibility: 'private' }).eq('id', npc.data!.id)
      await expectDelivery(scene, {})
    } finally {
      await finish(scene)
    }
  })

  test('A39: enabling or disabling a library reaches the members, without its name', async () => {
    const scene = await newScene()
    const { owner } = scene.players
    try {
      const library = await owner.client
        .from('crafting_libraries')
        .insert({ name: 'The DM’s secret pack' })
        .select('id')
        .single()
      expect(library.error).toBeNull()
      const toggle = (enabled: boolean) =>
        owner.client.rpc('set_campaign_crafting_library', {
          p_campaign_id: scene.campaignId,
          p_library_id: library.data!.id,
          p_enabled: enabled,
        })
      await rpcOk(toggle(true))
      await expectDelivery(scene, {
        a: ['crafting_library_changed'],
        b: ['crafting_library_changed'],
        c: ['crafting_library_changed'],
      })
      await rpcOk(toggle(false))
      await expectDelivery(scene, {
        a: ['crafting_library_changed'],
        b: ['crafting_library_changed'],
        c: ['crafting_library_changed'],
      })
      expect(JSON.stringify(await rowsOf(scene.players.a))).not.toContain('secret pack')
    } finally {
      await finish(scene)
    }
  })

  test('A38: a rest tells each owner how many visions and fragments, never which', async () => {
    const scene = await newScene()
    const { owner, a, b } = scene.players
    try {
      const ca = await character(a, scene.campaignId, 'A hero', true)
      await character(b, scene.campaignId, 'B hero', true)
      const library = await owner.client
        .from('crafting_libraries')
        .insert({ name: 'Pack' })
        .select('id')
        .single()
      expect(library.error).toBeNull()
      const imported = await owner.client.rpc('import_crafting_pack', {
        p_library_id: library.data!.id,
        p_pack: {
          format: 'the-goobers-guide-crafting-pack',
          version: 1,
          pack: { name: 'Pack' },
          items: [
            { id: 'alpha', name: 'Alpha', category: 'material', rarity: 'common', value_gp: 1 },
            { id: 'beta', name: 'Beta', category: 'material', rarity: 'common', value_gp: 1 },
            { id: 'product', name: 'Product', category: 'material', rarity: 'common', value_gp: 1 },
          ],
          recipes: [
            {
              id: 'product',
              output: { item: 'product', quantity: 1 },
              key_materials: [{ item: 'alpha', quantity: 1 }],
              materials: [{ item: 'beta', quantity: 2 }],
              crafting_cost_gp: 10,
              workdays: 1,
            },
          ],
        } as never,
        p_source_label: null as never,
      })
      expect(imported.error?.message ?? null).toBeNull()
      await arm(scene)

      // The rest records itself first and writes visions afterwards, in one transaction. Reproduce
      // that here, then let the deferred trigger run at the end of it.
      const out = localDatabaseQuery(
        `begin;
         insert into public.crafting_rests (id, campaign_id, called_by, character_count)
           values ('00000000-0000-4000-8000-0000000005e1', '${scene.campaignId}', '${owner.id}', 1);
         insert into public.character_visions (character_id, recipe_id, kind, new_in_rest_id)
           select '${ca}', r.id, 'vision', '00000000-0000-4000-8000-0000000005e1'
           from public.crafting_recipes as r where r.library_id = '${library.data!.id}';
         commit;
         select 'done';`,
        {},
      )
      expect(out.split('\n').pop()).toBe('done')

      // The rest row itself also fires A37 for the other members; A38 goes to the owner of the
      // character with counts only. The DM called the rest, so is not told about A37.
      const mine = (await next(scene, 'a')).map((row) => row.kind).sort()
      expect(mine).toEqual(['long_rest_called', 'visions_revealed'])
      const revealed = (await rowsOf(a)).find((row) => row.kind === 'visions_revealed')!
      expect(revealed.payload).toEqual({ visions: 1, fragments: 0 })
      expect(revealed.actor_id).toBeNull()
      expect((await next(scene, 'b')).map((row) => row.kind)).toEqual(['long_rest_called'])
    } finally {
      await finish(scene)
    }
  })
})

// --- Phase 4: mutes -------------------------------------------------------------------------------

test.describe('muting', () => {
  test('a muted category writes nothing for that player in that campaign, and unmuting resumes it', async () => {
    const scene = await newScene()
    const { owner, a } = scene.players
    try {
      await rpcOk(
        a.client.rpc('set_notification_category_muted', {
          p_campaign_id: scene.campaignId,
          p_category: 'campaign',
          p_muted: true,
        }),
      )
      await rpcOk(
        a.client.rpc('set_notification_category_muted', {
          p_campaign_id: scene.campaignId,
          p_category: 'campaign',
          p_muted: true,
        }),
      )
      const prefs = await a.client.from('notification_preferences').select('muted_categories')
      expect(prefs.data).toEqual([{ muted_categories: ['campaign'] }])

      await owner.client
        .from('campaigns')
        .update({ name: 'Renamed while muted' })
        .eq('id', scene.campaignId)
      await expectDelivery(scene, { b: ['campaign_renamed'], c: ['campaign_renamed'] })

      await rpcOk(
        a.client.rpc('set_notification_category_muted', {
          p_campaign_id: scene.campaignId,
          p_category: 'campaign',
          p_muted: false,
        }),
      )
      expect((await a.client.from('notification_preferences').select('*')).data).toEqual([])
      await owner.client.from('campaigns').update({ name: 'Back again' }).eq('id', scene.campaignId)
      await expectDelivery(scene, {
        a: ['campaign_renamed'],
        b: ['campaign_renamed'],
        c: ['campaign_renamed'],
      })
    } finally {
      await finish(scene)
    }
  })

  test('safety notices and requests cannot be muted', async () => {
    const scene = await newScene()
    const { owner, a, out } = scene.players
    try {
      for (const category of ['campaign', 'adventures', 'party', 'notes', 'crafting']) {
        await rpcOk(
          a.client.rpc('set_notification_category_muted', {
            p_campaign_id: scene.campaignId,
            p_category: category,
            p_muted: true,
          }),
        )
      }
      await rpcOk(
        owner.client.rpc('transfer_campaign_ownership', {
          p_campaign_id: scene.campaignId,
          p_profile_id: scene.players.b.id,
        }),
      )
      await expectDelivery(scene, {
        a: ['ownership_transferred'],
        b: ['ownership_transferred'],
        c: ['ownership_transferred'],
      })
      const newOwner = scene.players.b
      await rpcOk(
        newOwner.client.rpc('remove_campaign_member', {
          p_campaign_id: scene.campaignId,
          p_profile_id: a.id,
        }),
      )
      await expectDelivery(scene, {
        a: ['member_removed'],
        c: ['member_left'],
        owner: ['member_left'],
      })

      // An invitation (a request, outside any campaign) is never muted either.
      await rpcOk(
        newOwner.client.rpc('send_campaign_invitation', {
          p_campaign_id: scene.campaignId,
          p_username: out.username,
        }),
      )
      await expectDelivery(scene, { out: ['campaign_invited'] })
    } finally {
      await finish(scene)
    }
  })

  test('only a member can set a preference, only for a real category, and only their own are readable', async () => {
    const scene = await newScene()
    const { a, b, out } = scene.players
    try {
      const attempt = (player: Player, category: string) =>
        player.client.rpc('set_notification_category_muted', {
          p_campaign_id: scene.campaignId,
          p_category: category,
          p_muted: true,
        })
      expect((await rpcError(attempt(out, 'notes'))).message).toBe('inbox_campaign_unavailable')
      expect((await rpcError(attempt(a, 'requests'))).message).toBe('inbox_preference_invalid')
      expect((await rpcError(attempt(a, 'member_removed'))).message).toBe(
        'inbox_preference_invalid',
      )
      await rpcOk(attempt(a, 'notes'))
      expect((await b.client.from('notification_preferences').select('*')).data).toEqual([])
      expect(
        (
          await a.client
            .from('notification_preferences')
            .insert({ profile_id: a.id, campaign_id: scene.campaignId, muted_categories: [] })
        ).error?.code,
      ).toBe('42501')
      const anon = (await import('./support/localSupabase.ts')).localClient()
      expect(
        (
          await anon.rpc('set_notification_category_muted', {
            p_campaign_id: scene.campaignId,
            p_category: 'notes',
            p_muted: true,
          })
        ).error,
      ).not.toBeNull()
    } finally {
      await finish(scene)
    }
  })
})

// --- Phase 5: session reminders ------------------------------------------------------------------

test.describe('session reminders', () => {
  const run = () => localDatabaseQuery(`select private.send_session_reminders();`, {})

  test('A13: members are reminded once per scheduled session, and again if it moves', async () => {
    const scene = await newScene()
    const { owner } = scene.players
    const hours = (n: number) => new Date(Date.now() + n * 3600 * 1000).toISOString()
    const schedule = async (at: string | null) => {
      const { error } = await owner.client
        .from('campaign_overviews')
        .update({ next_session_at: at })
        .eq('campaign_id', scene.campaignId)
      expect(error).toBeNull()
    }
    const everyone = (kinds: string[]) =>
      Object.fromEntries(['owner', 'a', 'b', 'c'].map((name) => [name, kinds]))
    try {
      expect(
        (await owner.client.from('campaign_overviews').insert({ campaign_id: scene.campaignId }))
          .error,
      ).toBeNull()
      // Far away: scheduled, not yet due.
      await schedule(hours(72))
      await arm(scene)
      expect(Number(run().split('\n').pop())).toBeGreaterThanOrEqual(0)
      await expectDelivery(scene, {})

      await schedule(hours(20))
      await expectDelivery(scene, {
        a: ['next_session_scheduled'],
        b: ['next_session_scheduled'],
        c: ['next_session_scheduled'],
      })
      run()
      // The owner is a member, and a reminder has no actor, so they get it too.
      await expectDelivery(scene, everyone(['next_session_soon']))
      run()
      await expectDelivery(scene, {})

      // Rescheduling to another time within a day reminds again.
      await schedule(hours(22))
      await next(scene, 'a')
      run()
      expect((await next(scene, 'a')).map((row) => row.kind)).toEqual(['next_session_soon'])

      // A session in the past is never reminded.
      await schedule(hours(-2))
      await next(scene, 'a')
      run()
      expect(await next(scene, 'a')).toEqual([])
    } finally {
      await finish(scene)
    }
  })

  test('the reminder is scheduled with pg_cron and cannot be called by clients', async () => {
    expect(
      localDatabaseQuery(
        `select schedule || ':' || command from cron.job where jobname = 'm05-session-reminders';`,
        {},
      ),
    ).toBe('*/15 * * * *:select private.send_session_reminders()')
    expect(
      localDatabaseQuery(
        `select bool_or(has_function_privilege(r, 'private.send_session_reminders()', 'execute'))
         from unnest(array['anon', 'authenticated', 'service_role']) as r;`,
        {},
      ),
    ).toBe('f')
    const { players } = await newPlayers(['someone'])
    try {
      expect(
        (
          await players.someone.client
            .from('campaign_overviews')
            .select('next_session_reminded_for')
        ).error,
      ).toBeNull()
      expect(
        (
          await players.someone.client
            .from('campaign_overviews')
            .update({ next_session_reminded_for: new Date().toISOString() })
            .eq('campaign_id', '00000000-0000-4000-8000-00000000dead')
        ).error?.code,
      ).toBe('42501')
    } finally {
      await cleanup(players, [])
    }
  })
})
