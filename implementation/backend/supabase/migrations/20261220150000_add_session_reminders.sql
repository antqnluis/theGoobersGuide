begin;

-- M05 Phase 5: "next session soon" (docs/in-progress/M05-Inbox.md, A13 and N13).
--
-- A scheduler tells every member once, about 24 hours before the session. pg_cron ships with the
-- local Supabase image and is available on hosted projects. campaign_overviews records which
-- next_session_at was reminded, so rescheduling sends a new reminder and a rerun sends nothing.
-- Clients cannot write the column: campaign_overviews grants UPDATE per column.

insert into public.notification_kinds (kind, category, groupable, survives_departure)
values ('next_session_soon', 'campaign', false, false);

alter table public.campaign_overviews
  add column next_session_reminded_for timestamptz;

-- Sends every reminder that is due and returns how many campaigns it reminded. A session already
-- under 24 hours away when it is scheduled is reminded at the next run. Not callable by clients.
create function private.send_session_reminders()
returns integer
language plpgsql
security definer set search_path = ''
as $$
declare
  v_row record;
  v_count integer := 0;
begin
  for v_row in
    select o.campaign_id, o.next_session_at, o.next_session_note
    from public.campaign_overviews as o
    where o.next_session_at is not null
      and o.next_session_at > now()
      and o.next_session_at <= now() + interval '24 hours'
      and o.next_session_reminded_for is distinct from o.next_session_at
    order by o.next_session_at
    for update of o skip locked
  loop
    perform private.notify(
      array(select private.campaign_member_ids(v_row.campaign_id)),
      v_row.campaign_id,
      'next_session_soon',
      'campaign_overview',
      v_row.campaign_id,
      null,
      jsonb_build_object('next_session_at', v_row.next_session_at)
    );
    update public.campaign_overviews as o
    set next_session_reminded_for = v_row.next_session_at
    where o.campaign_id = v_row.campaign_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.send_session_reminders()
  from public, anon, authenticated, service_role;

-- The schedule. pg_cron is required for the reminders only: if the extension cannot be created
-- here (a hosted project that has not enabled it), the migration still applies and says so, and
-- the same two statements can be run once it is enabled.
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  perform cron.schedule(
    'm05-session-reminders',
    '*/15 * * * *',
    'select private.send_session_reminders()'
  );
exception
  when others then
    raise warning 'session reminders are not scheduled: % (%)', sqlerrm, sqlstate;
end;
$$;

commit;
