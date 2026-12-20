begin;

-- M05 Phase 2: campaign and membership events (docs/in-progress/M05-Inbox.md, A2-A12 and A14).
-- Each is an AFTER trigger on its source table, so no RPC can skip it.
--
--   A2  campaign_invitation_answered   an invitation is accepted or declined   -> the inviter
--   A3  campaign_invitation_cancelled  the owner cancels a pending invitation  -> the recipient
--   A5  member_left                    a member leaves or is removed           -> the remaining members
--   A6  member_removed                 the owner removes a member              -> the removed player
--   A7  ownership_transferred          ownership moves                         -> every member
--   A8  campaign_renamed               the name changes                        -> members
--   A9  campaign_deleted               the campaign is deleted                 -> every member
--   A10 overview_announcement          the announcement changes to non-empty   -> members
--   A11 overview_updated               location, chapter, situation, objective or last session (grouped)
--   A12 next_session_scheduled         next_session_at or its note changes     -> members
--   A14 camp_appearance_changed        a member changes their look (grouped)   -> the other members
--
-- A cancelled invitation has no campaign_id (the recipient is not a member and could not read the
-- row otherwise), like A1. Deleting a campaign cascades through campaign_members, so the departure
-- trigger does nothing once the campaign row is gone, and a BEFORE DELETE trigger tells members
-- once with campaign_id null (N6).

insert into public.notification_kinds (kind, category, groupable, survives_departure) values
  ('campaign_invitation_answered', 'campaign', false, false),
  ('campaign_invitation_cancelled', 'campaign', false, false),
  ('member_left', 'campaign', false, false),
  ('member_removed', 'campaign', false, true),
  ('ownership_transferred', 'campaign', false, true),
  ('campaign_renamed', 'campaign', false, false),
  ('campaign_deleted', 'campaign', false, true),
  ('overview_announcement', 'campaign', false, false),
  ('overview_updated', 'campaign', true, false),
  ('next_session_scheduled', 'campaign', false, false),
  ('camp_appearance_changed', 'campaign', true, false);

-- A2 and A3 -------------------------------------------------------------------------------------

create function private.notify_invitation_resolved()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if old.status <> 'pending' then
    return null;
  end if;

  if new.status in ('accepted', 'declined') then
    -- Only if the inviter can still read the campaign.
    perform private.notify(
      array(
        select r from private.campaign_member_ids(new.campaign_id) as r where r = new.inviter_id
      ),
      new.campaign_id,
      'campaign_invitation_answered',
      'campaign_invitation',
      new.id,
      new.recipient_id,
      jsonb_build_object('accepted', new.status = 'accepted')
    );
  elsif new.status = 'cancelled' then
    perform private.notify(
      array[new.recipient_id],
      null,
      'campaign_invitation_cancelled',
      'campaign_invitation',
      new.id,
      new.inviter_id,
      jsonb_build_object(
        'campaign_name', (select c.name from public.campaigns as c where c.id = new.campaign_id)
      )
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_invitation_resolved failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger campaign_invitations_notify_resolved
  after update of status on public.campaign_invitations
  for each row when (old.status is distinct from new.status)
  execute function private.notify_invitation_resolved();

-- A5 and A6 -------------------------------------------------------------------------------------

-- Leaving and removal delete the membership row. auth.uid() = the member means they left; any
-- other caller means they were removed. A deleted campaign (cascade) and an account deletion
-- (no caller) are not departures.
create function private.notify_member_departed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_name text;
begin
  if old.role <> 'member' or (select auth.uid()) is null then
    return null;
  end if;
  select c.name into v_name from public.campaigns as c where c.id = old.campaign_id;
  if not found then
    return null;
  end if;

  if (select auth.uid()) is distinct from old.profile_id then
    perform private.notify(
      array[old.profile_id],
      old.campaign_id,
      'member_removed',
      'campaign_member',
      old.id,
      (select auth.uid()),
      jsonb_build_object('campaign_name', v_name)
    );
  end if;
  -- The caller (the owner, when removing) already knows, so is not told.
  perform private.notify(
    array(
      select r from private.campaign_member_ids(old.campaign_id) as r
      where r is distinct from (select auth.uid())
    ),
    old.campaign_id,
    'member_left',
    'campaign_member',
    old.id,
    old.profile_id,
    '{}'::jsonb
  );
  return null;
exception
  when others then
    raise warning 'notify_member_departed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger campaign_members_notify_departed
  after delete on public.campaign_members
  for each row execute function private.notify_member_departed();

-- A7, A8 ----------------------------------------------------------------------------------------

create function private.notify_campaign_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.owner_id is distinct from old.owner_id then
    perform private.notify(
      array(select private.campaign_member_ids(new.id)),
      new.id,
      'ownership_transferred',
      'campaign',
      new.id,
      (select auth.uid()),
      jsonb_build_object(
        'campaign_name', new.name,
        'new_owner_name', private.profile_label(new.owner_id)
      )
    );
  end if;
  if new.name is distinct from old.name then
    perform private.notify(
      array(select private.campaign_member_ids(new.id)),
      new.id,
      'campaign_renamed',
      'campaign',
      new.id,
      (select auth.uid()),
      jsonb_build_object('old_name', old.name, 'campaign_name', new.name)
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_campaign_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger campaigns_notify_changed
  after update of owner_id, name on public.campaigns
  for each row execute function private.notify_campaign_changed();

-- A9 --------------------------------------------------------------------------------------------

create function private.notify_campaign_deleted()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  perform private.notify(
    array(select private.campaign_member_ids(old.id)),
    null,
    'campaign_deleted',
    'campaign',
    old.id,
    (select auth.uid()),
    jsonb_build_object('campaign_name', old.name)
  );
  return old;
exception
  when others then
    raise warning 'notify_campaign_deleted failed: % (%)', sqlerrm, sqlstate;
    return old;
end;
$$;

create trigger campaigns_notify_deleted
  before delete on public.campaigns
  for each row execute function private.notify_campaign_deleted();

-- A10, A11, A12 ---------------------------------------------------------------------------------

create function private.notify_overview_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_members uuid[] := array(select private.campaign_member_ids(new.campaign_id));
  v_old_announcement text := '';
  v_old_location text := '';
  v_old_chapter text := '';
  v_old_situation text := '';
  v_old_objective text := '';
  v_old_last_session text := '';
  v_old_next_at timestamptz;
  v_old_next_note text := '';
  v_fields text[] := '{}';
begin
  if tg_op = 'UPDATE' then
    v_old_announcement := old.announcement;
    v_old_location := old.location;
    v_old_chapter := old.chapter;
    v_old_situation := old.situation;
    v_old_objective := old.objective;
    v_old_last_session := old.last_session;
    v_old_next_at := old.next_session_at;
    v_old_next_note := old.next_session_note;
  end if;

  if new.announcement is distinct from v_old_announcement and btrim(new.announcement) <> '' then
    perform private.notify(
      v_members, new.campaign_id, 'overview_announcement', 'campaign_overview', new.campaign_id,
      v_actor, '{}'::jsonb
    );
  end if;

  if new.location is distinct from v_old_location then v_fields := array_append(v_fields, 'location'); end if;
  if new.chapter is distinct from v_old_chapter then v_fields := array_append(v_fields, 'chapter'); end if;
  if new.situation is distinct from v_old_situation then v_fields := array_append(v_fields, 'situation'); end if;
  if new.objective is distinct from v_old_objective then v_fields := array_append(v_fields, 'objective'); end if;
  if new.last_session is distinct from v_old_last_session then
    v_fields := array_append(v_fields, 'last_session');
  end if;
  if cardinality(v_fields) > 0 then
    perform private.notify(
      v_members, new.campaign_id, 'overview_updated', 'campaign_overview', new.campaign_id,
      v_actor, jsonb_build_object('fields', to_jsonb(v_fields))
    );
  end if;

  if new.next_session_at is not null
     and (new.next_session_at is distinct from v_old_next_at
          or new.next_session_note is distinct from v_old_next_note) then
    perform private.notify(
      v_members, new.campaign_id, 'next_session_scheduled', 'campaign_overview', new.campaign_id,
      v_actor, jsonb_build_object('next_session_at', new.next_session_at)
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_overview_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger campaign_overviews_notify_insert
  after insert on public.campaign_overviews
  for each row execute function private.notify_overview_changed();
create trigger campaign_overviews_notify_update
  after update on public.campaign_overviews
  for each row execute function private.notify_overview_changed();

-- A14 -------------------------------------------------------------------------------------------

create function private.notify_appearance_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  perform private.notify(
    array(select private.campaign_member_ids(new.campaign_id)),
    new.campaign_id,
    'camp_appearance_changed',
    'campaign_member',
    new.profile_id,
    new.profile_id,
    '{}'::jsonb
  );
  return null;
exception
  when others then
    raise warning 'notify_appearance_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger campaign_appearances_notify_insert
  after insert on public.campaign_appearances
  for each row execute function private.notify_appearance_changed();
create trigger campaign_appearances_notify_update
  after update on public.campaign_appearances
  for each row
  when ((old.cloak, old.skin, old.headwear, old.pack) is distinct from
        (new.cloak, new.skin, new.headwear, new.pack))
  execute function private.notify_appearance_changed();
create trigger campaign_custom_sprites_notify_insert
  after insert on public.campaign_custom_sprites
  for each row execute function private.notify_appearance_changed();
create trigger campaign_custom_sprites_notify_update
  after update on public.campaign_custom_sprites
  for each row when (old.pixels is distinct from new.pixels)
  execute function private.notify_appearance_changed();

revoke all on function
  private.notify_invitation_resolved(),
  private.notify_member_departed(),
  private.notify_campaign_changed(),
  private.notify_campaign_deleted(),
  private.notify_overview_changed(),
  private.notify_appearance_changed()
  from public, anon, authenticated, service_role;

commit;
