begin;

-- M05 Phase 4: notes, NPCs, and crafting events, and per-campaign mutes
-- (docs/in-progress/M05-Inbox.md, A33-A39, N9).
--
--   A33 note_shared              a note is created as, or changed to, campaign-visible  -> members
--   A34 note_edited              a shared note is edited (grouped, Q1)                  -> members
--   A35 npc_shared / A36 npc_edited   the same for NPCs
--   A38 visions_revealed         a long rest reveals visions or fragments               -> the character's owner, counts only
--   A39 crafting_library_changed a library is enabled on or disabled for the campaign   -> members
--
-- A private row turned shared notifies as "shared"; a shared row turned private notifies nobody.
-- Only a shared row's author name and title are in the payload, which every member can already read.

alter table public.notification_kinds
  add column mutable boolean not null default true;

insert into public.notification_kinds (kind, category, groupable, survives_departure, mutable) values
  ('note_shared', 'notes', true, false, true),
  ('note_edited', 'notes', true, false, true),
  ('npc_shared', 'notes', true, false, true),
  ('npc_edited', 'notes', true, false, true),
  ('visions_revealed', 'crafting', false, false, true),
  ('crafting_library_changed', 'crafting', false, false, true);

-- Safety-relevant notices cannot be muted (N9); requests are not in a mutable category at all.
update public.notification_kinds
set mutable = false
where kind in ('member_removed', 'ownership_transferred', 'campaign_deleted');

-- 1. Preferences -------------------------------------------------------------------------------

create table public.notification_preferences (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  muted_categories text[] not null default '{}'
    check (muted_categories <@ array['party', 'adventures', 'notes', 'campaign', 'crafting']::text[]),
  updated_at timestamptz not null default now(),
  primary key (profile_id, campaign_id)
);

create index notification_preferences_campaign_idx on public.notification_preferences (campaign_id);

alter table public.notification_preferences enable row level security;
revoke all on table public.notification_preferences from public, anon, authenticated, service_role;
grant select on table public.notification_preferences to authenticated;

create policy "People can read their own notification preferences"
  on public.notification_preferences for select to authenticated
  using (profile_id = (select auth.uid()));

-- Mute or unmute one category in one campaign. Only a current member can set it, and a row with
-- nothing muted is removed so the table holds only real choices.
create function public.set_notification_category_muted(
  p_campaign_id uuid,
  p_category text,
  p_muted boolean
)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_caller uuid := (select auth.uid());
begin
  if v_caller is null then
    raise insufficient_privilege using message = 'inbox_sign_in_required';
  end if;
  if p_campaign_id is null or p_muted is null
     or p_category is null
     or p_category <> all (array['party', 'adventures', 'notes', 'campaign', 'crafting']) then
    raise invalid_parameter_value using message = 'inbox_preference_invalid';
  end if;
  if not exists (
    select 1 from public.campaign_members as m
    where m.campaign_id = p_campaign_id and m.profile_id = v_caller
  ) then
    raise exception 'inbox_campaign_unavailable';
  end if;

  if p_muted then
    insert into public.notification_preferences as pref (profile_id, campaign_id, muted_categories)
    values (v_caller, p_campaign_id, array[p_category])
    on conflict (profile_id, campaign_id) do update
      set muted_categories = array(
            select distinct c from unnest(pref.muted_categories || p_category) as c order by c
          ),
          updated_at = now();
  else
    update public.notification_preferences as pref
    set muted_categories = array_remove(pref.muted_categories, p_category), updated_at = now()
    where pref.profile_id = v_caller and pref.campaign_id = p_campaign_id;
    delete from public.notification_preferences as pref
    where pref.profile_id = v_caller and pref.campaign_id = p_campaign_id
      and cardinality(pref.muted_categories) = 0;
  end if;
end;
$$;

revoke all on function public.set_notification_category_muted(uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_notification_category_muted(uuid, text, boolean)
  to authenticated;

-- 2. private.notify honours mutes (N9) ---------------------------------------------------------

-- The Phase 1 function plus one check: a muted category in this campaign writes nothing for that
-- recipient. Requests, unmutable kinds, and rows outside any campaign are never muted.
create or replace function private.notify(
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
    if v_kind.mutable and v_kind.category <> 'request' and p_campaign_id is not null
       and exists (
         select 1 from public.notification_preferences as pref
         where pref.profile_id = v_recipient
           and pref.campaign_id = p_campaign_id
           and v_kind.category = any (pref.muted_categories)
       ) then
      continue;
    end if;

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

-- 3. A33-A36: notes and NPCs -------------------------------------------------------------------

-- Notes and NPCs are written one row at a time by their authors, but an import writes many, so a
-- share is grouped per author (N7) and an edit per row.
create function private.notify_note_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_members uuid[];
  v_old_visibility text;
begin
  -- A foreign-key action (a deleted character or account) only clears a column.
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  if new.visibility <> 'campaign' then
    return null;
  end if;
  v_members := array(select private.campaign_member_ids(new.campaign_id));
  if tg_op = 'UPDATE' then
    v_old_visibility := old.visibility;
  end if;

  if v_old_visibility is distinct from 'campaign' then
    perform private.notify(
      v_members, new.campaign_id, 'note_shared', 'note_author', v_actor, v_actor,
      jsonb_build_object('title', new.title)
    );
  else
    perform private.notify(
      v_members, new.campaign_id, 'note_edited', 'note', new.id, v_actor,
      jsonb_build_object('title', new.title)
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_note_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger notes_notify_insert
  after insert on public.notes
  for each row execute function private.notify_note_changed();
create trigger notes_notify_update
  after update on public.notes
  for each row
  when (old.visibility is distinct from new.visibility
        or (old.title, old.body) is distinct from (new.title, new.body))
  execute function private.notify_note_changed();

create function private.notify_npc_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_members uuid[];
  v_old_visibility text;
begin
  if tg_op = 'UPDATE' and pg_trigger_depth() > 1 then
    return null;
  end if;
  if new.visibility <> 'campaign' then
    return null;
  end if;
  v_members := array(select private.campaign_member_ids(new.campaign_id));
  if tg_op = 'UPDATE' then
    v_old_visibility := old.visibility;
  end if;

  if v_old_visibility is distinct from 'campaign' then
    perform private.notify(
      v_members, new.campaign_id, 'npc_shared', 'npc_author', v_actor, v_actor,
      jsonb_build_object('name', new.name)
    );
  else
    perform private.notify(
      v_members, new.campaign_id, 'npc_edited', 'npc', new.id, v_actor,
      jsonb_build_object('name', new.name)
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_npc_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger npcs_notify_insert
  after insert on public.npcs
  for each row execute function private.notify_npc_changed();
create trigger npcs_notify_update
  after update on public.npcs
  for each row
  when (old.visibility is distinct from new.visibility
        or (old.name, old.role, old.location, old.body)
           is distinct from (new.name, new.role, new.location, new.body))
  execute function private.notify_npc_changed();

-- 4. A38: visions revealed ---------------------------------------------------------------------

-- call_long_rest records the rest first and writes the visions afterwards, in the same
-- transaction. A deferred constraint trigger runs at the end of that transaction, when every
-- vision of this rest exists, so call_long_rest itself needs no change. Each owner gets one row
-- with counts only, never recipe names (M04 C6, W7). The caller is not excluded: a DM who also
-- plays learns about their own character, so no actor is passed.
create function private.notify_visions_revealed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_row record;
begin
  for v_row in
    select c.owner_id,
           count(*) filter (where v.kind = 'vision')::integer as visions,
           count(*) filter (where v.kind = 'fragment')::integer as fragments
    from public.character_visions as v
    join public.characters as c on c.id = v.character_id
    where v.new_in_rest_id = new.id
      and exists (
        select 1 from public.campaign_members as m
        where m.campaign_id = new.campaign_id and m.profile_id = c.owner_id
      )
    group by c.owner_id
  loop
    perform private.notify(
      array[v_row.owner_id], new.campaign_id, 'visions_revealed', 'crafting_rest', new.id, null,
      jsonb_build_object('visions', v_row.visions, 'fragments', v_row.fragments)
    );
  end loop;
  return null;
exception
  when others then
    raise warning 'notify_visions_revealed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create constraint trigger crafting_rests_notify_visions
  after insert on public.crafting_rests
  deferrable initially deferred
  for each row execute function private.notify_visions_revealed();

-- 5. A39: libraries enabled or disabled --------------------------------------------------------

-- The library's name is the DM's and is not copied; players learn what changed from A37 and the
-- recipes they can see. Deleting the campaign cascades through this table and says nothing.
create function private.notify_crafting_library_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_campaign_id uuid := case when tg_op = 'DELETE' then old.campaign_id else new.campaign_id end;
  v_library_id uuid := case when tg_op = 'DELETE' then old.library_id else new.library_id end;
begin
  if tg_op = 'DELETE' and not exists (
    select 1 from public.campaigns as c where c.id = v_campaign_id
  ) then
    return null;
  end if;
  perform private.notify(
    array(select private.campaign_member_ids(v_campaign_id)),
    v_campaign_id,
    'crafting_library_changed',
    'crafting_library',
    v_library_id,
    (select auth.uid()),
    jsonb_build_object('enabled', tg_op = 'INSERT')
  );
  return null;
exception
  when others then
    raise warning 'notify_crafting_library_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger campaign_crafting_libraries_notify_insert
  after insert on public.campaign_crafting_libraries
  for each row execute function private.notify_crafting_library_changed();
create trigger campaign_crafting_libraries_notify_delete
  after delete on public.campaign_crafting_libraries
  for each row execute function private.notify_crafting_library_changed();

revoke all on function
  private.notify_note_changed(),
  private.notify_npc_changed(),
  private.notify_visions_revealed(),
  private.notify_crafting_library_changed()
  from public, anon, authenticated, service_role;

commit;
