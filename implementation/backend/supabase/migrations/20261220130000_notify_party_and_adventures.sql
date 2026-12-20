begin;

-- M05 Phase 3: party, character, and adventure events (docs/in-progress/M05-Inbox.md, A15-A32).
--
--   A15 character_joined_party        a character joins the party                     -> members
--   A16 character_left_party          a character leaves the party                    -> members
--   A17 character_status_changed      retired, deceased, or active again              -> members
--   A18 sheet_shared                  a sheet becomes visible to the campaign         -> members
--   A19 adventure_created_main        a main adventure is created                     -> members
--   A20 adventure_invited             an invitation is sent to a player (request)     -> the invited player
--   A21 adventure_proposal_pending    a participant is proposed (request)             -> accepted participants
--   A22 adventure_invitation_answered an invitee accepts or declines                  -> accepted participants
--   A23 adventure_participant_left    a participant leaves                            -> remaining participants
--   A24 adventure_share_requested     the first share consent (request)               -> participants who have not
--   A25 adventure_shared              an adventure becomes readable by the party      -> party members who could not read it
--   A26 adventure_archived            archived or restored                            -> readers
--   A27 adventure_status_changed      status changes                                  -> readers
--   A28 adventure_details_edited      title, next step, reference, description (grouped)
--   A29 adventure_objective_added     (grouped)
--   A30 adventure_objective_completed completed or reopened
--   A31 adventure_update_posted       a progress update
--   A32 adventure_handoff_attached    a handoff is attached to an existing adventure
--
-- "Readers" are the people who can read the adventure at that moment (N5). A handoff writes
-- details, objectives, and an update in one call and then records itself, so those writes are
-- quiet and only A32 speaks for an attach. No notification carries a
-- sheet's contents, only a character's name, which every member can already read.

insert into public.notification_kinds (kind, category, groupable, survives_departure) values
  ('character_joined_party', 'party', false, false),
  ('character_left_party', 'party', false, false),
  ('character_status_changed', 'party', false, false),
  ('sheet_shared', 'party', false, false),
  ('adventure_created_main', 'adventures', false, false),
  ('adventure_invited', 'request', false, false),
  ('adventure_proposal_pending', 'request', false, false),
  ('adventure_invitation_answered', 'adventures', false, false),
  ('adventure_participant_left', 'adventures', false, false),
  ('adventure_share_requested', 'request', false, false),
  ('adventure_shared', 'adventures', false, false),
  ('adventure_archived', 'adventures', false, false),
  ('adventure_status_changed', 'adventures', false, false),
  ('adventure_details_edited', 'adventures', true, false),
  ('adventure_objective_added', 'adventures', true, false),
  ('adventure_objective_completed', 'adventures', false, false),
  ('adventure_update_posted', 'adventures', false, false),
  ('adventure_handoff_attached', 'adventures', false, false);

-- Recipients (N5) ------------------------------------------------------------------------------

-- Who can read an adventure right now. Mirrors private.visible_adventure_ids, which can only answer
-- for the caller; a local-stack test compares the two for every account and adventure so they
-- cannot drift.
create function private.adventure_reader_ids(p_adventure_id uuid)
returns setof uuid
language sql
stable
security definer set search_path = ''
as $$
  select m.profile_id
  from public.adventures as a
  join public.campaign_members as m on m.campaign_id = a.campaign_id
  where a.id = p_adventure_id
    and (
      (a.type = 'main' and (a.archived_at is null or a.created_by = m.profile_id))
      or exists (
        select 1 from public.adventure_participants as p
        where p.adventure_id = a.id and p.profile_id = m.profile_id and p.status = 'accepted'
      )
      or (
        a.visibility = 'party'
        and a.archived_at is null
        and exists (
          select 1 from public.characters as c
          where c.campaign_id = a.campaign_id and c.owner_id = m.profile_id and c.in_party
        )
      )
    );
$$;

create function private.adventure_participant_ids(p_adventure_id uuid)
returns setof uuid
language sql
stable
security definer set search_path = ''
as $$
  select p.profile_id
  from public.adventure_participants as p
  where p.adventure_id = p_adventure_id and p.status = 'accepted';
$$;

-- True while a handoff or an adventure's creation is still filling the adventure in: its details,
-- objectives, and update are reported once (A19 or A32), not one by one. An adventure created in
-- this transaction has created_at = now(); an attach sets m05.quiet in lock_handoff_target below.
create function private.adventure_activity_is_quiet(p_adventure_created_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_adventure_created_at = now()
    or coalesce(current_setting('m05.quiet', true), '') = 'on';
$$;

revoke all on function
  private.adventure_reader_ids(uuid),
  private.adventure_participant_ids(uuid),
  private.adventure_activity_is_quiet(timestamptz)
  from public, anon, authenticated, service_role;

-- attach_adventure_handoff takes this lock first and runs in one transaction, so quieting here
-- covers everything it writes. The body is the existing one plus the set_config.
create or replace function private.lock_handoff_target(p_adventure_id uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_adventure public.adventures;
begin
  if p_adventure_id is null or private.lock_adventure_campaign(p_adventure_id) is null then
    raise exception 'adventure_unavailable';
  end if;

  v_adventure := private.lock_adventure_row(p_adventure_id);
  if v_adventure.id is null
    or v_adventure.id not in (select private.writable_adventure_ids())
  then
    raise exception 'adventure_unavailable';
  end if;
  if v_adventure.archived_at is not null then
    raise exception 'adventure_archived';
  end if;

  perform set_config('m05.quiet', 'on', true);
end;
$$;

-- A15-A18: characters ---------------------------------------------------------------------------

create function private.notify_character_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_members uuid[] := array(select private.campaign_member_ids(new.campaign_id));
  v_payload jsonb := jsonb_build_object('character_name', new.name);
begin
  if tg_op = 'INSERT' then
    if new.in_party then
      perform private.notify(
        v_members, new.campaign_id, 'character_joined_party', 'character', new.id,
        new.owner_id, v_payload
      );
    end if;
  elsif new.status is distinct from old.status then
    perform private.notify(
      v_members, new.campaign_id, 'character_status_changed', 'character', new.id,
      new.owner_id, v_payload || jsonb_build_object('status', new.status)
    );
  elsif new.in_party is distinct from old.in_party then
    if new.in_party then
      perform private.notify(
        v_members, new.campaign_id, 'character_joined_party', 'character', new.id,
        new.owner_id, v_payload
      );
    elsif new.owner_id = any (v_members) then
      -- A player who has left the campaign is covered by member_left.
      perform private.notify(
        v_members, new.campaign_id, 'character_left_party', 'character', new.id,
        new.owner_id, v_payload
      );
    end if;
  end if;

  if new.sheet_visibility = 'campaign'
     and (tg_op = 'INSERT' or old.sheet_visibility is distinct from 'campaign') then
    perform private.notify(
      v_members, new.campaign_id, 'sheet_shared', 'character', new.id, new.owner_id, v_payload
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_character_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger characters_notify_insert
  after insert on public.characters
  for each row execute function private.notify_character_changed();
create trigger characters_notify_update
  after update of status, in_party, sheet_visibility on public.characters
  for each row execute function private.notify_character_changed();

-- A19, A25-A28: adventures ----------------------------------------------------------------------

create function private.notify_adventure_created()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.type = 'main' then
    perform private.notify(
      array(select private.adventure_reader_ids(new.id)),
      new.campaign_id,
      'adventure_created_main',
      'adventure',
      new.id,
      new.created_by,
      jsonb_build_object('adventure_title', new.title)
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_adventure_created failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger adventures_notify_created
  after insert on public.adventures
  for each row execute function private.notify_adventure_created();

create function private.notify_adventure_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_payload jsonb := jsonb_build_object('adventure_title', new.title);
  v_quiet boolean := private.adventure_activity_is_quiet(new.created_at);
begin
  -- Readers are computed after the change, so a restored adventure reaches whoever can read it
  -- now, and an archived one reaches only the people who still can.
  if new.visibility = 'party' and old.visibility is distinct from 'party' then
    perform private.notify(
      array(
        select r from private.adventure_reader_ids(new.id) as r
        where r not in (select private.adventure_participant_ids(new.id))
      ),
      new.campaign_id, 'adventure_shared', 'adventure', new.id, v_actor, v_payload
    );
  end if;

  if (new.archived_at is null) is distinct from (old.archived_at is null) then
    perform private.notify(
      array(select private.adventure_reader_ids(new.id)),
      new.campaign_id, 'adventure_archived', 'adventure', new.id, v_actor,
      v_payload || jsonb_build_object('archived', new.archived_at is not null)
    );
  end if;

  if new.status is distinct from old.status and not v_quiet then
    perform private.notify(
      array(select private.adventure_reader_ids(new.id)),
      new.campaign_id, 'adventure_status_changed', 'adventure', new.id, v_actor,
      v_payload || jsonb_build_object('status', new.status)
    );
  end if;

  if (new.title, new.next_step, new.reference, new.description)
       is distinct from (old.title, old.next_step, old.reference, old.description)
     and not v_quiet then
    perform private.notify(
      array(select private.adventure_reader_ids(new.id)),
      new.campaign_id, 'adventure_details_edited', 'adventure', new.id, v_actor, v_payload
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_adventure_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger adventures_notify_changed
  after update of visibility, archived_at, status, title, next_step, reference, description
  on public.adventures
  for each row execute function private.notify_adventure_changed();

-- A20-A24: participants -------------------------------------------------------------------------

create function private.notify_adventure_participant_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_title text := (select a.title from public.adventures as a where a.id = new.adventure_id);
  v_character text :=
    (select c.name from public.characters as c where c.id = new.character_id);
  v_old_status text;
  v_old_consent boolean := false;
begin
  if tg_op = 'UPDATE' then
    v_old_status := old.status;
    v_old_consent := old.share_consent;
  end if;

  if new.status = 'proposed' and v_old_status is distinct from 'proposed' then
    -- A21: the proposer approves by proposing, so they are the actor and never a recipient.
    perform private.notify(
      array(select private.adventure_participant_ids(new.adventure_id)),
      new.campaign_id, 'adventure_proposal_pending', 'adventure_participant', new.id,
      (select auth.uid()),
      jsonb_build_object('adventure_title', v_title, 'character_name', v_character)
    );
  end if;

  if tg_op <> 'UPDATE' then
    return null;
  end if;

  if old.status = 'proposed' and new.status = 'invited' then
    -- A20: sent once every accepted participant has approved.
    perform private.notify(
      array[new.profile_id], new.campaign_id, 'adventure_invited', 'adventure_participant',
      new.id, new.invited_by,
      jsonb_build_object('adventure_title', v_title, 'character_name', v_character)
    );
  elsif old.status = 'invited' and new.status in ('accepted', 'declined') then
    perform private.notify(
      array(select private.adventure_participant_ids(new.adventure_id)),
      new.campaign_id, 'adventure_invitation_answered', 'adventure_participant', new.id,
      new.profile_id,
      jsonb_build_object(
        'adventure_title', v_title,
        'character_name', v_character,
        'accepted', new.status = 'accepted'
      )
    );
  elsif old.status = 'accepted' and new.status = 'left' then
    -- Leaving the whole campaign is reported once, as member_left.
    if exists (
      select 1 from public.campaign_members as m
      where m.campaign_id = new.campaign_id and m.profile_id = new.profile_id
    ) then
      perform private.notify(
        array(select private.adventure_participant_ids(new.adventure_id)),
        new.campaign_id, 'adventure_participant_left', 'adventure_participant', new.id,
        new.profile_id,
        jsonb_build_object('adventure_title', v_title, 'character_name', v_character)
      );
    end if;
  end if;

  -- A24: only the first consent asks the others; later ones are answers, not requests. "Not now"
  -- clears every consent, so a new request starts again from nothing.
  if new.share_consent and not v_old_consent
     and not exists (
       select 1 from public.adventure_participants as other
       where other.adventure_id = new.adventure_id
         and other.id <> new.id
         and other.status = 'accepted'
         and other.share_consent
     ) then
    perform private.notify(
      array(
        select p from private.adventure_participant_ids(new.adventure_id) as p
        where p <> new.profile_id
      ),
      new.campaign_id, 'adventure_share_requested', 'adventure', new.adventure_id,
      new.profile_id, jsonb_build_object('adventure_title', v_title)
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_adventure_participant_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger adventure_participants_notify_insert
  after insert on public.adventure_participants
  for each row execute function private.notify_adventure_participant_changed();
create trigger adventure_participants_notify_update
  after update on public.adventure_participants
  for each row
  when (old.status is distinct from new.status or old.share_consent is distinct from new.share_consent)
  execute function private.notify_adventure_participant_changed();

-- A29-A32: objectives, updates, handoffs --------------------------------------------------------

create function private.notify_adventure_objective_changed()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_adventure public.adventures;
begin
  select * into v_adventure from public.adventures as a where a.id = new.adventure_id;
  if not found or private.adventure_activity_is_quiet(v_adventure.created_at) then
    return null;
  end if;

  if tg_op = 'INSERT' then
    perform private.notify(
      array(select private.adventure_reader_ids(new.adventure_id)),
      v_adventure.campaign_id, 'adventure_objective_added', 'adventure', new.adventure_id,
      (select auth.uid()),
      jsonb_build_object('adventure_title', v_adventure.title, 'objective_title', new.title)
    );
  elsif new.done is distinct from old.done then
    perform private.notify(
      array(select private.adventure_reader_ids(new.adventure_id)),
      v_adventure.campaign_id, 'adventure_objective_completed', 'adventure_objective', new.id,
      (select auth.uid()),
      jsonb_build_object(
        'adventure_title', v_adventure.title, 'objective_title', new.title, 'done', new.done
      )
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_adventure_objective_changed failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger adventure_objectives_notify_insert
  after insert on public.adventure_objectives
  for each row execute function private.notify_adventure_objective_changed();
create trigger adventure_objectives_notify_update
  after update of done on public.adventure_objectives
  for each row when (old.done is distinct from new.done)
  execute function private.notify_adventure_objective_changed();

create function private.notify_adventure_update_posted()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_adventure public.adventures;
begin
  select * into v_adventure from public.adventures as a where a.id = new.adventure_id;
  if found and not private.adventure_activity_is_quiet(v_adventure.created_at) then
    perform private.notify(
      array(select private.adventure_reader_ids(new.adventure_id)),
      v_adventure.campaign_id, 'adventure_update_posted', 'adventure_update', new.id,
      new.author_id, jsonb_build_object('adventure_title', v_adventure.title)
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_adventure_update_posted failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger adventure_updates_notify_insert
  after insert on public.adventure_updates
  for each row execute function private.notify_adventure_update_posted();

-- A handoff that creates an adventure is covered by that adventure's own events.
create function private.notify_adventure_handoff_attached()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.kind = 'attach' then
    perform private.notify(
      array(select private.adventure_reader_ids(new.adventure_id)),
      new.campaign_id, 'adventure_handoff_attached', 'adventure', new.adventure_id,
      new.imported_by,
      jsonb_build_object(
        'adventure_title', (select a.title from public.adventures as a where a.id = new.adventure_id),
        'change_count', new.change_count
      )
    );
  end if;
  return null;
exception
  when others then
    raise warning 'notify_adventure_handoff_attached failed: % (%)', sqlerrm, sqlstate;
    return null;
end;
$$;

create trigger adventure_handoffs_notify_insert
  after insert on public.adventure_handoffs
  for each row execute function private.notify_adventure_handoff_attached();

revoke all on function
  private.notify_character_changed(),
  private.notify_adventure_created(),
  private.notify_adventure_changed(),
  private.notify_adventure_participant_changed(),
  private.notify_adventure_objective_changed(),
  private.notify_adventure_update_posted(),
  private.notify_adventure_handoff_attached()
  from public, anon, authenticated, service_role;

commit;
