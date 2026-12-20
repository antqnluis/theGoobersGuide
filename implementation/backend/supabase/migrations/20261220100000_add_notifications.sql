begin;

-- M05 Phase 1: the notifications core (docs/in-progress/M05-Inbox.md, N1-N11).
--
--   * public.notification_kinds: the catalogue. Every stored kind, its category (for muting
--     later), whether it can be grouped, and whether its recipient keeps seeing it after leaving
--     the campaign. Adding a kind later is one insert, not a constraint change.
--   * public.notifications: one row per recipient. Clients may only SELECT; rows are written by
--     private.notify (called from triggers) and marked read through RPCs.
--   * private.campaign_member_ids: recipient set for campaign-wide events.
--   * get_my_needs_you / count_my_inbox / mark_*_read: the inbox's read and mark surface.

-- 1. Catalogue ---------------------------------------------------------------------------------

create table public.notification_kinds (
  kind text primary key check (kind ~ '^[a-z][a-z0-9_]{1,63}$'),
  -- 'request' rows mirror a pending request (N1) and are born read; the others are activity.
  category text not null check (category in ('request', 'campaign', 'party', 'adventures', 'notes', 'crafting')),
  -- Grouped into one unread row per (kind, subject) within six hours (N7).
  groupable boolean not null default false,
  -- Still readable after the recipient is no longer a member (N6).
  survives_departure boolean not null default false
);

alter table public.notification_kinds enable row level security;
revoke all on table public.notification_kinds from public, anon, authenticated, service_role;
grant select on table public.notification_kinds to authenticated;
create policy "Signed-in users can read the notification catalogue"
  on public.notification_kinds for select to authenticated
  using (true);

insert into public.notification_kinds (kind, category, groupable, survives_departure) values
  ('campaign_invited', 'request', false, false),
  ('member_joined', 'campaign', false, false),
  ('long_rest_called', 'crafting', false, false);

-- 2. Notifications -----------------------------------------------------------------------------

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  -- Null for things outside any campaign, such as an invitation to one you have not joined.
  campaign_id uuid references public.campaigns (id) on delete cascade,
  kind text not null references public.notification_kinds (kind),
  subject_type text not null check (char_length(subject_type) between 1 and 40),
  subject_id uuid,
  actor_id uuid references public.profiles (id) on delete set null,
  -- A snapshot of text the recipient could already read (names, titles, counts), plus actor_name.
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 2048),
  group_count integer not null default 1 check (group_count >= 1),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc, id desc);
create index notifications_recipient_unread_idx
  on public.notifications (recipient_id) where read_at is null;
create index notifications_campaign_idx on public.notifications (campaign_id);
create index notifications_actor_idx on public.notifications (actor_id);
create index notifications_group_idx
  on public.notifications (recipient_id, kind, subject_type, subject_id) where read_at is null;

-- 3. Visibility (N4, N6) -----------------------------------------------------------------------

-- A row is visible to its recipient when it is outside any campaign, the campaign is current, or
-- its kind survives departure. Used by the select policy and by the counting RPC, so they agree.
create function private.notification_is_visible(p_campaign_id uuid, p_kind text)
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select p_campaign_id is null
    or p_campaign_id in (select private.current_campaign_ids())
    or exists (
      select 1 from public.notification_kinds as k
      where k.kind = p_kind and k.survives_departure
    );
$$;

revoke all on function private.notification_is_visible(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function private.notification_is_visible(uuid, text) to authenticated;

alter table public.notifications enable row level security;
revoke all on table public.notifications from public, anon, authenticated, service_role;
grant select on table public.notifications to authenticated;

create policy "Recipients can read their own visible notifications"
  on public.notifications for select to authenticated
  using (
    recipient_id = (select auth.uid())
    and private.notification_is_visible(campaign_id, kind)
  );

-- 4. Recipient helpers (N5) --------------------------------------------------------------------

create function private.campaign_member_ids(p_campaign_id uuid)
returns setof uuid
language sql
stable
security definer set search_path = ''
as $$
  select m.profile_id from public.campaign_members as m where m.campaign_id = p_campaign_id;
$$;

-- What a notification shows as the actor: the display name, else the username.
create function private.profile_label(p_profile_id uuid)
returns text
language sql
stable
security definer set search_path = ''
as $$
  select coalesce(nullif(btrim(p.display_name), ''), p.username)
  from public.profiles as p
  where p.id = p_profile_id;
$$;

revoke all on function private.campaign_member_ids(uuid), private.profile_label(uuid)
  from public, anon, authenticated, service_role;

-- 5. private.notify (N2, N5, N7, N8) -----------------------------------------------------------

-- Writes one row per recipient. The actor is never notified. A failure is logged and swallowed so
-- a notification can never fail the action that caused it. Not callable by clients.
create function private.notify(
  p_recipients uuid[],
  p_campaign_id uuid,
  p_kind text,
  p_subject_type text,
  p_subject_id uuid,
  p_actor_id uuid,
  p_payload jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_kind public.notification_kinds;
  v_recipient uuid;
  v_payload jsonb;
  v_now timestamptz := clock_timestamp();
  v_updated integer;
begin
  select * into v_kind from public.notification_kinds where kind = p_kind;
  if not found then
    raise exception 'unknown notification kind %', p_kind;
  end if;

  v_payload := coalesce(p_payload, '{}'::jsonb)
    || case
      when p_actor_id is null then '{}'::jsonb
      else jsonb_build_object('actor_name', private.profile_label(p_actor_id))
    end;

  for v_recipient in
    select distinct r
    from unnest(p_recipients) as r
    where r is not null and r is distinct from p_actor_id
    order by r
  loop
    -- Grouping: fold into this recipient's unread row for the same subject (N7).
    if v_kind.groupable and p_subject_id is not null then
      update public.notifications as n
      set group_count = n.group_count + 1,
          created_at = v_now,
          actor_id = p_actor_id,
          payload = v_payload
      where n.id = (
        select g.id from public.notifications as g
        where g.recipient_id = v_recipient
          and g.kind = p_kind
          and g.subject_type = p_subject_type
          and g.subject_id = p_subject_id
          and g.read_at is null
          and g.created_at > v_now - interval '6 hours'
        order by g.created_at desc
        limit 1
      );
      get diagnostics v_updated = row_count;
    else
      v_updated := 0;
    end if;

    if v_updated = 0 then
      insert into public.notifications (
        recipient_id, campaign_id, kind, subject_type, subject_id, actor_id, payload,
        created_at, read_at
      )
      values (
        v_recipient, p_campaign_id, p_kind, p_subject_type, p_subject_id, p_actor_id, v_payload,
        v_now, case when v_kind.category = 'request' then v_now end
      );
    end if;

    -- Retention (N8): read rows past 90 days, and read rows beyond the newest 200. Unread rows
    -- are never deleted.
    delete from public.notifications as o
    where o.recipient_id = v_recipient
      and o.read_at is not null
      and (
        o.read_at < v_now - interval '90 days'
        or o.id in (
          select r.id from public.notifications as r
          where r.recipient_id = v_recipient
          order by r.created_at desc, r.id desc
          offset 200
        )
      );
  end loop;
exception
  when others then
    raise warning 'notify(%) failed: % (%)', p_kind, sqlerrm, sqlstate;
end;
$$;

revoke all on function private.notify(uuid[], uuid, text, text, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- 6. Requests: "Needs you" (N1) ----------------------------------------------------------------

-- Pending requests, read live from their source tables so an item vanishes the moment it is
-- answered, cancelled, or no longer applies. p_campaign_id null returns everything, including
-- campaign invitations; a campaign id returns that campaign's adventure requests only.
-- The adventure conditions mirror count_my_adventure_requests (a local-stack test compares them).
create function public.get_my_needs_you(p_campaign_id uuid default null)
returns jsonb
language sql
stable
security definer set search_path = ''
as $$
  with me as (select (select auth.uid()) as id),
  current_campaigns as (
    select c.id, c.name
    from public.campaigns as c
    where c.id in (select private.current_campaign_ids())
      and (p_campaign_id is null or c.id = p_campaign_id)
  ),
  campaign_invites as (
    select jsonb_build_object(
      'type', 'campaign_invitation',
      'id', i.id,
      'campaign_id', null,
      'campaign_name', c.name,
      'subject_id', i.id,
      'actor_name', coalesce(nullif(btrim(p.display_name), ''), p.username),
      'created_at', i.created_at
    ) as item, i.created_at as sort_at
    from public.campaign_invitations as i
    join public.campaigns as c on c.id = i.campaign_id
    left join public.profiles as p on p.id = i.inviter_id
    where p_campaign_id is null
      and i.recipient_id = (select id from me)
      and i.status = 'pending'
  ),
  adventure_invitations as (
    select jsonb_build_object(
      'type', 'adventure_invitation',
      'id', ap.id,
      'campaign_id', cc.id,
      'campaign_name', cc.name,
      'subject_id', a.id,
      'title', a.title,
      'created_at', ap.updated_at
    ) as item, ap.updated_at as sort_at
    from public.adventure_participants as ap
    join public.adventures as a on a.id = ap.adventure_id
    join current_campaigns as cc on cc.id = ap.campaign_id
    where ap.profile_id = (select id from me)
      and ap.status = 'invited'
      and a.archived_at is null
  ),
  adventure_approvals as (
    select jsonb_build_object(
      'type', 'adventure_approval',
      'id', pending.id,
      'campaign_id', cc.id,
      'campaign_name', cc.name,
      'subject_id', a.id,
      'title', a.title,
      'created_at', pending.updated_at
    ) as item, pending.updated_at as sort_at
    from public.adventure_participants as pending
    join public.adventures as a on a.id = pending.adventure_id
    join current_campaigns as cc on cc.id = pending.campaign_id
    where pending.status = 'proposed'
      and a.archived_at is null
      and exists (
        select 1 from public.adventure_participants as mine
        where mine.adventure_id = pending.adventure_id
          and mine.profile_id = (select id from me)
          and mine.status = 'accepted'
      )
      and not exists (
        select 1 from public.adventure_invite_approvals as approval
        where approval.participant_id = pending.id
          and approval.approver_id = (select id from me)
      )
  ),
  share_requests as (
    select jsonb_build_object(
      'type', 'adventure_share',
      'id', a.id,
      'campaign_id', cc.id,
      'campaign_name', cc.name,
      'subject_id', a.id,
      'title', a.title,
      'created_at', a.updated_at
    ) as item, a.updated_at as sort_at
    from public.adventures as a
    join current_campaigns as cc on cc.id = a.campaign_id
    where a.type <> 'main'
      and a.visibility = 'participants'
      and a.archived_at is null
      and exists (
        select 1 from public.adventure_participants as mine
        where mine.adventure_id = a.id
          and mine.profile_id = (select id from me)
          and mine.status = 'accepted'
          and not mine.share_consent
      )
      and exists (
        select 1 from public.adventure_participants as other
        where other.adventure_id = a.id and other.status = 'accepted' and other.share_consent
      )
  ),
  everything as (
    select * from campaign_invites
    union all select * from adventure_invitations
    union all select * from adventure_approvals
    union all select * from share_requests
  )
  select coalesce(jsonb_agg(e.item order by e.sort_at desc), '[]'::jsonb) from everything as e;
$$;

-- 7. Counts and marking read -------------------------------------------------------------------

-- One row per campaign (and one with a null campaign_id for things outside any campaign):
-- requests waiting, plus unread activity the caller can see. The badge is their sum.
create function public.count_my_inbox()
returns table (campaign_id uuid, needs_you integer, unread integer)
language sql
stable
security definer set search_path = ''
as $$
  with needs as (
    select (item ->> 'campaign_id')::uuid as campaign_id, count(*)::integer as n
    from jsonb_array_elements(public.get_my_needs_you(null)) as item
    group by 1
  ),
  unread as (
    select n.campaign_id, count(*)::integer as n
    from public.notifications as n
    where n.recipient_id = (select auth.uid())
      and n.read_at is null
      and private.notification_is_visible(n.campaign_id, n.kind)
    group by 1
  )
  select k.campaign_id, sum(k.needs)::integer, sum(k.unread)::integer
  from (
    select needs.campaign_id, needs.n as needs, 0 as unread from needs
    union all
    select unread.campaign_id, 0, unread.n from unread
  ) as k
  group by k.campaign_id;
$$;

create function public.mark_notifications_read(p_ids uuid[])
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'inbox_sign_in_required';
  end if;
  update public.notifications as n
  set read_at = now()
  where n.id = any (coalesce(p_ids, '{}'))
    and n.recipient_id = (select auth.uid())
    and n.read_at is null
    and private.notification_is_visible(n.campaign_id, n.kind);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- p_campaign_id null marks everything visible; a campaign id marks that campaign's rows only.
create function public.mark_all_notifications_read(p_campaign_id uuid default null)
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'inbox_sign_in_required';
  end if;
  update public.notifications as n
  set read_at = now()
  where n.recipient_id = (select auth.uid())
    and n.read_at is null
    and (p_campaign_id is null or n.campaign_id = p_campaign_id)
    and private.notification_is_visible(n.campaign_id, n.kind);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function
  public.get_my_needs_you(uuid),
  public.count_my_inbox(),
  public.mark_notifications_read(uuid[]),
  public.mark_all_notifications_read(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.get_my_needs_you(uuid),
  public.count_my_inbox(),
  public.mark_notifications_read(uuid[]),
  public.mark_all_notifications_read(uuid)
  to authenticated;

-- 8. Realtime (N10) ----------------------------------------------------------------------------

-- Delivery checks each subscriber's select policy, so a row reaches its recipient only. Default
-- replica identity: deletes (retention) carry no policy-checked row and the client ignores them.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
    ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

commit;
