begin;

-- Slots spent never exceed the slots the sheet has. When a sheet's maximum at a level is lowered
-- (in the editor or by an import update), the spent count there is cut to the new maximum, and a
-- level with no slots left on the sheet drops out. Without this, a stale spent count would come
-- back if the maximum were raised again. Every write to the row passes through here, so both
-- the body save and the owner's slot updates stay consistent.
--
-- Entries that are not a level '1' to '9' with a number are left as they are, so the column's
-- CHECK constraint still rejects them with its own error.
create function private.clamp_spell_slots_used()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  max_slots jsonb := coalesce(new.sheet -> 'spell_slots', '{}'::jsonb);
begin
  if jsonb_typeof(new.spell_slots_used) <> 'object' then
    return new;
  end if;
  if jsonb_typeof(max_slots) <> 'object' then
    max_slots := '{}'::jsonb;
  end if;

  new.spell_slots_used := coalesce(
    (
      select jsonb_object_agg(used.key, used.value)
      from (
        select
          entry.key,
          case
            when entry.key ~ '^[1-9]$' and jsonb_typeof(entry.value) = 'number' then
              to_jsonb(least(
                (entry.value #>> '{}')::numeric,
                case
                  when jsonb_typeof(max_slots -> entry.key) = 'number'
                    then (max_slots ->> entry.key)::numeric
                  else 0
                end
              ))
            else entry.value
          end as value
        from jsonb_each(new.spell_slots_used) as entry
      ) as used
      where jsonb_typeof(used.value) <> 'number' or (used.value #>> '{}')::numeric > 0
    ),
    '{}'::jsonb
  );

  return new;
end;
$$;

revoke all on function private.clamp_spell_slots_used()
  from public, anon, authenticated, service_role;

create trigger character_sheets_clamp_spell_slots_used
  before update on public.character_sheets
  for each row execute function private.clamp_spell_slots_used();

commit;
