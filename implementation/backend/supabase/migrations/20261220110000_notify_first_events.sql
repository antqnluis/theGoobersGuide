begin;

-- M05 Phase 1: the first three notification kinds, enough to prove the inbox end to end.
-- Each is an AFTER trigger on the source table, so no RPC can skip it (docs/in-progress/M05-Inbox.md §8).
--
--   A1  campaign_invited   a campaign invitation is sent          -> the recipient (a request row)
--   A4  member_joined      a player joins the campaign            -> the other members
--   A37 long_rest_called   the DM calls a long rest               -> the other members
--
-- An invitation row has no campaign_id: the recipient is not a member yet and cannot read the
-- campaign, so the name is a snapshot and the row stays visible after they answer.

-- A1 --------------------------------------------------------------------------------------------

create function private.notify_campaign_invited()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.status = 'pending' then
    perform private.notify(
      array[new.recipient_id],
      null,
      'campaign_invited',
      'campaign_invitation',
      new.id,
      new.inviter_id,
      jsonb_build_object(
        'campaign_name', (select c.name from public.campaigns as c where c.id = new.campaign_id)
      )
    );
  end if;
  return null;
end;
$$;

create trigger campaign_invitations_notify_invited
  after insert on public.campaign_invitations
  for each row execute function private.notify_campaign_invited();

-- A4 --------------------------------------------------------------------------------------------

-- The owner's own membership row is written when the campaign is created and is not a join.
create function private.notify_member_joined()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.role = 'member' then
    perform private.notify(
      array(select private.campaign_member_ids(new.campaign_id)),
      new.campaign_id,
      'member_joined',
      'campaign_member',
      new.id,
      new.profile_id,
      jsonb_build_object(
        'campaign_name', (select c.name from public.campaigns as c where c.id = new.campaign_id)
      )
    );
  end if;
  return null;
end;
$$;

create trigger campaign_members_notify_joined
  after insert on public.campaign_members
  for each row execute function private.notify_member_joined();

-- A37 -------------------------------------------------------------------------------------------

create function private.notify_long_rest_called()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  perform private.notify(
    array(select private.campaign_member_ids(new.campaign_id)),
    new.campaign_id,
    'long_rest_called',
    'crafting_rest',
    new.id,
    new.called_by,
    jsonb_build_object(
      'campaign_name', (select c.name from public.campaigns as c where c.id = new.campaign_id)
    )
  );
  return null;
end;
$$;

create trigger crafting_rests_notify_called
  after insert on public.crafting_rests
  for each row execute function private.notify_long_rest_called();

revoke all on function
  private.notify_campaign_invited(),
  private.notify_member_joined(),
  private.notify_long_rest_called()
  from public, anon, authenticated, service_role;

commit;
