import { expect, test } from '@playwright/test'
import { inboxKinds } from '../src/features/inbox/inboxKinds.ts'
import { localDatabaseQuery } from './support/localSupabase.ts'
import {
  cleanup,
  createCampaign,
  invite,
  newPlayers,
  rpcOk,
  type Player,
} from './support/localPlayers.ts'

// M05 Phase 1: the notifications core and its first three kinds (campaign_invited, member_joined,
// long_rest_called), against the real local stack. The plan is docs/in-progress/M05-Inbox.md.

type Row = {
  id: string
  kind: string
  campaign_id: string | null
  actor_id: string | null
  payload: Record<string, unknown>
  group_count: number
  read_at: string | null
}

async function inbox(player: Player): Promise<Row[]> {
  const { data, error } = await player.client
    .from('notifications')
    .select('id, kind, campaign_id, actor_id, payload, group_count, read_at')
    .order('created_at', { ascending: true })
  expect(error).toBeNull()
  return data as Row[]
}

const kinds = async (player: Player) => (await inbox(player)).map((row) => row.kind)

async function counts(player: Player) {
  const { data, error } = await player.client.rpc('count_my_inbox')
  expect(error).toBeNull()
  return data as { campaign_id: string | null; needs_you: number; unread: number }[]
}

async function needsYou(player: Player, campaignId: string | null = null) {
  const { data, error } = await player.client.rpc('get_my_needs_you', {
    p_campaign_id: campaignId,
  })
  expect(error).toBeNull()
  return data as { type: string; campaign_id: string | null; campaign_name: string }[]
}

async function sendInvitation(owner: Player, campaignId: string, recipient: Player) {
  await rpcOk(
    owner.client.rpc('send_campaign_invitation', {
      p_campaign_id: campaignId,
      p_username: recipient.username,
    }),
  )
  const { data } = await recipient.client.rpc('list_my_campaign_invitations')
  return (data as { id: string }[])[0].id
}

test.describe('catalog', () => {
  test('every stored kind has a sentence in the app, and the app knows no other kind', () => {
    const stored = localDatabaseQuery(
      `select string_agg(kind, ',' order by kind) from public.notification_kinds;`,
      {},
    )
    expect(stored.split(',')).toEqual(Object.keys(inboxKinds).sort())
  })

  test('clients can only select; the catalogue is read-only; the table is published', () => {
    const grants = localDatabaseQuery(
      `select string_agg(r || ':' || p || ':' || has_table_privilege(r, 'public.notifications', p),
                         ',' order by r, p)
       from unnest(array['anon', 'authenticated', 'service_role']) as r,
            unnest(array['select', 'insert', 'update', 'delete']) as p;`,
      {},
    )
    expect(grants).toBe(
      [
        'anon:delete:false',
        'anon:insert:false',
        'anon:select:false',
        'anon:update:false',
        'authenticated:delete:false',
        'authenticated:insert:false',
        'authenticated:select:true',
        'authenticated:update:false',
        'service_role:delete:false',
        'service_role:insert:false',
        'service_role:select:false',
        'service_role:update:false',
      ].join(','),
    )
    expect(
      localDatabaseQuery(
        `select has_table_privilege('authenticated', 'public.notification_kinds', 'select')
              and not has_table_privilege('authenticated', 'public.notification_kinds', 'insert')
              and not has_table_privilege('anon', 'public.notification_kinds', 'select');`,
        {},
      ),
    ).toBe('t')
    expect(
      localDatabaseQuery(
        `select count(*) from pg_publication_tables
         where pubname = 'supabase_realtime' and tablename = 'notifications';`,
        {},
      ),
    ).toBe('1')
    // Helpers and private.notify are not callable by clients.
    expect(
      localDatabaseQuery(
        `select bool_or(has_function_privilege(r, f, 'execute'))
         from unnest(array['anon', 'authenticated', 'service_role']) as r,
              unnest(array[
                'private.notify(uuid[], uuid, text, text, uuid, uuid, jsonb)',
                'private.campaign_member_ids(uuid)',
                'private.profile_label(uuid)'
              ]) as f;`,
        {},
      ),
    ).toBe('f')
  })

  test('clients cannot insert, update, or delete notifications', async () => {
    const { players } = await newPlayers(['owner', 'guest'])
    const { owner, guest } = players
    let campaignId = ''
    try {
      campaignId = await createCampaign(owner, 'Inbox grants')
      await invite(owner, campaignId, guest)
      const [mine] = await inbox(guest)
      expect(mine).toBeTruthy()

      const insert = await guest.client.from('notifications').insert({
        recipient_id: guest.id,
        kind: 'member_joined',
        subject_type: 'x',
      })
      expect(insert.error?.code).toBe('42501')
      const update = await guest.client
        .from('notifications')
        .update({ read_at: new Date().toISOString() })
        .eq('id', mine.id)
      expect(update.error?.code).toBe('42501')
      const remove = await guest.client.from('notifications').delete().eq('id', mine.id)
      expect(remove.error?.code).toBe('42501')
      expect(await inbox(guest)).toHaveLength(1)
    } finally {
      await cleanup(players, [campaignId])
    }
  })
})

test.describe('campaign_invited (A1) and "Needs you"', () => {
  test('goes to the recipient only, outside any campaign, born read, and survives the answer', async () => {
    const { players } = await newPlayers(['owner', 'guest', 'other'])
    const { owner, guest, other } = players
    let campaignId = ''
    try {
      campaignId = await createCampaign(owner, 'Lantern Vale')
      const invitationId = await sendInvitation(owner, campaignId, guest)

      const [row] = await inbox(guest)
      expect(row.kind).toBe('campaign_invited')
      expect(row.campaign_id).toBeNull()
      expect(row.actor_id).toBe(owner.id)
      expect(row.read_at).not.toBeNull()
      expect(row.payload).toMatchObject({ campaign_name: 'Lantern Vale' })
      expect(row.payload.actor_name).toBeTruthy()
      expect(await kinds(owner)).toEqual([])
      expect(await kinds(other)).toEqual([])

      // The request is read live; the guest sees it, nobody else does.
      const pending = await needsYou(guest)
      expect(pending).toHaveLength(1)
      expect(pending[0]).toMatchObject({
        type: 'campaign_invitation',
        campaign_id: null,
        campaign_name: 'Lantern Vale',
      })
      expect(await needsYou(owner)).toEqual([])
      expect(await needsYou(other)).toEqual([])
      expect(await needsYou(guest, campaignId)).toEqual([])
      expect(await counts(guest)).toEqual([{ campaign_id: null, needs_you: 1, unread: 0 }])

      await rpcOk(
        guest.client.rpc('respond_to_campaign_invitation', {
          p_invitation_id: invitationId,
          p_accept: false,
        }),
      )
      expect(await needsYou(guest)).toEqual([])
      expect(await counts(guest)).toEqual([])
      expect(await kinds(guest)).toEqual(['campaign_invited'])
    } finally {
      await cleanup(players, [campaignId])
    }
  })
})

test.describe('member_joined (A4)', () => {
  test('goes to the other members, never the new member, an outsider, or at creation', async () => {
    const { players } = await newPlayers(['owner', 'first', 'second', 'outsider'])
    const { owner, first, second, outsider } = players
    let campaignId = ''
    try {
      campaignId = await createCampaign(owner, 'Joiners')
      expect(await kinds(owner)).toEqual([])

      await invite(owner, campaignId, first)
      // The owner also hears that the invitation was answered (A2).
      expect(await kinds(owner)).toEqual(['campaign_invitation_answered', 'member_joined'])
      expect((await inbox(owner)).find((row) => row.kind === 'member_joined')).toMatchObject({
        campaign_id: campaignId,
        actor_id: first.id,
        read_at: null,
        payload: expect.objectContaining({ campaign_name: 'Joiners' }),
      })
      expect(await kinds(first)).toEqual(['campaign_invited'])

      await invite(owner, campaignId, second)
      expect(await kinds(owner)).toEqual([
        'campaign_invitation_answered',
        'member_joined',
        'campaign_invitation_answered',
        'member_joined',
      ])
      expect(await kinds(first)).toEqual(['campaign_invited', 'member_joined'])
      expect(await kinds(second)).toEqual(['campaign_invited'])
      expect(await kinds(outsider)).toEqual([])

      expect(await counts(owner)).toEqual([{ campaign_id: campaignId, needs_you: 0, unread: 4 }])
    } finally {
      await cleanup(players, [campaignId])
    }
  })
})

test.describe('long_rest_called (A37)', () => {
  test('goes to the other members only', async () => {
    const { players } = await newPlayers(['owner', 'guest', 'outsider'])
    const { owner, guest, outsider } = players
    let campaignId = ''
    try {
      campaignId = await createCampaign(owner, 'Rest stop')
      await invite(owner, campaignId, guest)
      await rpcOk(owner.client.rpc('call_long_rest', { p_campaign_id: campaignId }))

      expect(await kinds(guest)).toEqual(['campaign_invited', 'long_rest_called'])
      const rest = (await inbox(guest))[1]
      expect(rest).toMatchObject({ campaign_id: campaignId, actor_id: owner.id, read_at: null })
      expect(await kinds(owner)).toEqual(['campaign_invitation_answered', 'member_joined'])
      expect(await kinds(outsider)).toEqual([])
    } finally {
      await cleanup(players, [campaignId])
    }
  })
})

test.describe('marking read', () => {
  test('marks only the caller’s own rows, by id or by campaign', async () => {
    const { players } = await newPlayers(['owner', 'guest'])
    const { owner, guest } = players
    let campaignId = ''
    try {
      campaignId = await createCampaign(owner, 'Mark me')
      await invite(owner, campaignId, guest)
      const [joined] = await inbox(owner)
      expect(joined.read_at).toBeNull()

      // Someone else's id marks nothing.
      const stranger = await guest.client.rpc('mark_notifications_read', { p_ids: [joined.id] })
      expect(stranger.data).toBe(0)
      expect((await inbox(owner))[0].read_at).toBeNull()

      const mine = await owner.client.rpc('mark_notifications_read', { p_ids: [joined.id] })
      expect(mine.data).toBe(1)
      expect((await inbox(owner))[0].read_at).not.toBeNull()
      expect((await owner.client.rpc('mark_notifications_read', { p_ids: [joined.id] })).data).toBe(
        0,
      )

      await rpcOk(owner.client.rpc('call_long_rest', { p_campaign_id: campaignId }))
      expect((await counts(guest))[0]).toMatchObject({ campaign_id: campaignId, unread: 1 })
      const other = await guest.client.rpc('mark_all_notifications_read', {
        p_campaign_id: '00000000-0000-4000-8000-00000000dead',
      })
      expect(other.data).toBe(0)
      const all = await guest.client.rpc('mark_all_notifications_read', {
        p_campaign_id: campaignId,
      })
      expect(all.data).toBe(1)
      expect(await counts(guest)).toEqual([])
    } finally {
      await cleanup(players, [campaignId])
    }
  })

  test('requires a signed-in caller', async () => {
    const { players } = await newPlayers(['someone'])
    const anon = (await import('./support/localSupabase.ts')).localClient()
    const { error } = await anon.rpc('mark_all_notifications_read', { p_campaign_id: null })
    expect(error).not.toBeNull()
    await cleanup(players, [])
  })
})

test.describe('departure (N4, N6)', () => {
  test('a departed member no longer sees that campaign’s rows, and sees them again on return', async () => {
    const { players } = await newPlayers(['owner', 'guest'])
    const { owner, guest } = players
    let campaignId = ''
    try {
      campaignId = await createCampaign(owner, 'Leavers')
      await invite(owner, campaignId, guest)
      await rpcOk(owner.client.rpc('call_long_rest', { p_campaign_id: campaignId }))
      expect(await kinds(guest)).toEqual(['campaign_invited', 'long_rest_called'])

      await rpcOk(guest.client.rpc('leave_campaign', { p_campaign_id: campaignId }))
      // The invitation sits outside any campaign, so it stays; the rest row is hidden.
      expect(await kinds(guest)).toEqual(['campaign_invited'])
      expect(await counts(guest)).toEqual([])
      const hidden = await guest.client.rpc('mark_all_notifications_read', {
        p_campaign_id: campaignId,
      })
      expect(hidden.data).toBe(0)
    } finally {
      await cleanup(players, [campaignId])
    }
  })
})

test.describe('private.notify', () => {
  const fixture = `
begin;
insert into auth.users (id, aud, role, email)
  values ('00000000-0000-4000-8000-0000000005a1', 'authenticated', 'authenticated', 'm5-actor@example.test'),
         ('00000000-0000-4000-8000-0000000005b2', 'authenticated', 'authenticated', 'm5-reader@example.test');
insert into public.notification_kinds (kind, category, groupable)
  values ('m5_grouped', 'campaign', true), ('m5_plain', 'campaign', false);
`
  const ACTOR = "'00000000-0000-4000-8000-0000000005a1'"
  const READER = "'00000000-0000-4000-8000-0000000005b2'"
  const notify = (
    kind: string,
    subject: string,
    recipients = `array[${READER}, ${ACTOR}]::uuid[]`,
  ) =>
    `select private.notify(${recipients}, null::uuid, '${kind}', 'thing', '${subject}'::uuid, ${ACTOR}::uuid, '{"n": 1}'::jsonb);`
  const SUBJECT = '00000000-0000-4000-8000-0000000005c3'
  const query = (sql: string) => localDatabaseQuery(`${fixture}${sql}\nrollback;`, {})

  test('never notifies the actor, writes one row per recipient, snapshots the actor name', () => {
    const out = query(`
      ${notify('m5_plain', SUBJECT)}
      select count(*) filter (where recipient_id = ${READER}) || ',' ||
             count(*) filter (where recipient_id = ${ACTOR}) || ',' ||
             bool_and(payload ? 'actor_name')
      from public.notifications where kind = 'm5_plain';`)
    expect(out.split('\n').pop()).toBe('1,0,true')
  })

  test('groups into one unread row within six hours, but never reopens a read row', () => {
    const out = query(`
      ${notify('m5_grouped', SUBJECT)}
      ${notify('m5_grouped', SUBJECT)}
      ${notify('m5_grouped', SUBJECT)}
      select 'grouped:' || count(*) || ':' || max(group_count) from public.notifications
        where recipient_id = ${READER} and kind = 'm5_grouped';
      update public.notifications set read_at = now() where recipient_id = ${READER};
      ${notify('m5_grouped', SUBJECT)}
      select 'reopened:' || count(*) from public.notifications
        where recipient_id = ${READER} and kind = 'm5_grouped';
      update public.notifications set read_at = now() where recipient_id = ${READER};
      update public.notifications set created_at = now() - interval '7 hours', read_at = null
        where recipient_id = ${READER} and group_count = 3;
      ${notify('m5_grouped', SUBJECT)}
      select 'stale:' || count(*) from public.notifications
        where recipient_id = ${READER} and kind = 'm5_grouped';`)
    const lines = out.split('\n').filter((line) => /^(grouped|reopened|stale):/.test(line))
    expect(lines).toEqual(['grouped:1:3', 'reopened:2', 'stale:3'])
  })

  test('does not group kinds that are not groupable', () => {
    const out = query(`
      ${notify('m5_plain', SUBJECT)}
      ${notify('m5_plain', SUBJECT)}
      select count(*) from public.notifications where kind = 'm5_plain' and recipient_id = ${READER};`)
    expect(out.split('\n').pop()).toBe('2')
  })

  test('trims read rows past 90 days and beyond the newest 200, but never unread rows', () => {
    const out = query(`
      insert into public.notifications (recipient_id, kind, subject_type, created_at, read_at)
        select ${READER}, 'm5_plain', 'old', now() - interval '100 days', now() - interval '99 days';
      insert into public.notifications (recipient_id, kind, subject_type, created_at, read_at)
        select ${READER}, 'm5_plain', 'filler', now() - (g || ' minutes')::interval, now()
        from generate_series(1, 230) as g;
      insert into public.notifications (recipient_id, kind, subject_type, created_at)
        select ${READER}, 'm5_plain', 'unread', now() - interval '200 days'
        from generate_series(1, 3);
      ${notify('m5_plain', SUBJECT)}
      select 'old:' || count(*) from public.notifications where subject_type = 'old';
      select 'unread:' || count(*) from public.notifications where subject_type = 'unread';
      select 'total_read:' || count(*) from public.notifications
        where recipient_id = ${READER} and read_at is not null;`)
    const lines = out.split('\n').filter((line) => /^(old|unread|total_read):/.test(line))
    expect(lines[0]).toBe('old:0')
    expect(lines[1]).toBe('unread:3')
    expect(Number(lines[2].split(':')[1])).toBeLessThanOrEqual(200)
  })

  test('a failing notification never fails the caller', () => {
    const out = query(`
      select private.notify(array[${READER}]::uuid[], null::uuid, 'no_such_kind', 'thing', null::uuid, ${ACTOR}::uuid, '{}'::jsonb);
      select 'survived:' || count(*) from public.notifications where recipient_id = ${READER};`)
    expect(out.split('\n').pop()).toBe('survived:0')
  })
})

test.describe('requests agree with the existing counters', () => {
  test('a campaign with no adventure requests reports none, as count_my_adventure_requests does', async () => {
    const { players } = await newPlayers(['owner', 'guest'])
    const { owner, guest } = players
    let campaignId = ''
    try {
      campaignId = await createCampaign(owner, 'Counters')
      await invite(owner, campaignId, guest)
      const legacy = await guest.client.rpc('count_my_adventure_requests', {
        p_campaign_id: campaignId,
      })
      expect(legacy.data).toBe(0)
      expect(await needsYou(guest, campaignId)).toEqual([])
    } finally {
      await cleanup(players, [campaignId])
    }
  })
})
