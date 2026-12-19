begin;

-- Prepared spells and the spells cast into slots.
--
-- 1. Each structured spell may carry a `prepared` flag (true or false), saved with the body.
--    Stored sheets have no such key, so they stay valid. Same signature and grants (create or
--    replace keeps both); only the key list and the flag check differ.
create or replace function private.character_sheet_is_valid(p_sheet jsonb)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  top_keys constant text[] := array[
    'version', 'abilities', 'saving_throws', 'skills', 'attacks',
    'features', 'spells', 'spell_slots', 'spell_list', 'notes', 'alignment', 'experience'
  ];
  ability_keys constant text[] := array['str', 'dex', 'con', 'int', 'wis', 'cha'];
  slot_levels constant text[] := array['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  skill_keys constant text[] := array[
    'acrobatics', 'animal_handling', 'arcana', 'athletics', 'deception', 'history',
    'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception',
    'performance', 'persuasion', 'religion', 'sleight_of_hand', 'stealth', 'survival'
  ];
  entry record;
  element jsonb;
  seen text[] := array[]::text[];
  attack_ids text[] := array[]::text[];
  spell_ids text[] := array[]::text[];
  spell_keys constant text[] := array[
    'id', 'name', 'level', 'casting_time', 'range', 'components', 'duration', 'school',
    'damage', 'description', 'concentration', 'ritual', 'prepared'
  ];
  spell_limits constant jsonb := '{"name": 80, "casting_time": 40, "range": 40, "components": 60, "duration": 40, "school": 40, "damage": 60, "description": 800}';
begin
  if p_sheet is null or jsonb_typeof(p_sheet) <> 'object' then
    return false;
  end if;

  for entry in select key, value from jsonb_each(p_sheet) loop
    if not entry.key = any (top_keys) then
      return false;
    end if;
  end loop;

  if p_sheet ? 'version' and p_sheet -> 'version' <> '1'::jsonb then
    return false;
  end if;

  if p_sheet ? 'abilities' then
    if jsonb_typeof(p_sheet -> 'abilities') <> 'object' then
      return false;
    end if;
    for entry in select key, value from jsonb_each(p_sheet -> 'abilities') loop
      if not entry.key = any (ability_keys)
        or jsonb_typeof(entry.value) <> 'number'
        or (entry.value #>> '{}')::numeric <> trunc((entry.value #>> '{}')::numeric)
        or (entry.value #>> '{}')::numeric not between 1 and 30
      then
        return false;
      end if;
    end loop;
  end if;

  if p_sheet ? 'saving_throws' then
    if jsonb_typeof(p_sheet -> 'saving_throws') <> 'array' then
      return false;
    end if;
    for element in select value from jsonb_array_elements(p_sheet -> 'saving_throws') loop
      if jsonb_typeof(element) <> 'string'
        or not (element #>> '{}') = any (ability_keys)
        or (element #>> '{}') = any (seen)
      then
        return false;
      end if;
      seen := seen || (element #>> '{}');
    end loop;
  end if;

  if p_sheet ? 'skills' then
    if jsonb_typeof(p_sheet -> 'skills') <> 'object' then
      return false;
    end if;
    for entry in select key, value from jsonb_each(p_sheet -> 'skills') loop
      if not entry.key = any (skill_keys)
        or jsonb_typeof(entry.value) <> 'string'
        or (entry.value #>> '{}') not in ('proficient', 'expertise')
      then
        return false;
      end if;
    end loop;
  end if;

  if p_sheet ? 'attacks' then
    if jsonb_typeof(p_sheet -> 'attacks') <> 'array'
      or jsonb_array_length(p_sheet -> 'attacks') > 30
    then
      return false;
    end if;
    for element in select value from jsonb_array_elements(p_sheet -> 'attacks') loop
      if jsonb_typeof(element) <> 'object'
        or jsonb_typeof(element -> 'id') is distinct from 'string'
        or (element ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or (element ->> 'id') = any (attack_ids)
      then
        return false;
      end if;
      attack_ids := attack_ids || (element ->> 'id');
    end loop;
  end if;

  -- Slots per spell level: an object keyed '1' to '9', each a whole number of 0 to 99.
  if p_sheet ? 'spell_slots' then
    if jsonb_typeof(p_sheet -> 'spell_slots') <> 'object' then
      return false;
    end if;
    for entry in select key, value from jsonb_each(p_sheet -> 'spell_slots') loop
      if not entry.key = any (slot_levels)
        or jsonb_typeof(entry.value) <> 'number'
        or (entry.value #>> '{}')::numeric <> trunc((entry.value #>> '{}')::numeric)
        or (entry.value #>> '{}')::numeric not between 0 and 99
      then
        return false;
      end if;
    end loop;
  end if;

  -- Structured spells: up to 60, each with a unique lowercase UUID id, a name, a level from 0
  -- (cantrip) to 9, short text fields within their limits, and two flags.
  if p_sheet ? 'spell_list' then
    if jsonb_typeof(p_sheet -> 'spell_list') <> 'array'
      or jsonb_array_length(p_sheet -> 'spell_list') > 60
    then
      return false;
    end if;
    for element in select value from jsonb_array_elements(p_sheet -> 'spell_list') loop
      if jsonb_typeof(element) <> 'object'
        or jsonb_typeof(element -> 'id') is distinct from 'string'
        or (element ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or (element ->> 'id') = any (spell_ids)
        or jsonb_typeof(element -> 'name') is distinct from 'string'
        or char_length(element ->> 'name') not between 1 and 80
        or jsonb_typeof(element -> 'level') is distinct from 'number'
        or (element ->> 'level')::numeric <> trunc((element ->> 'level')::numeric)
        or (element ->> 'level')::numeric not between 0 and 9
      then
        return false;
      end if;
      spell_ids := spell_ids || (element ->> 'id');
      for entry in select key, value from jsonb_each(element) loop
        if not entry.key = any (spell_keys) then
          return false;
        end if;
        if entry.key in ('concentration', 'ritual', 'prepared') and jsonb_typeof(entry.value) <> 'boolean' then
          return false;
        end if;
        if spell_limits ? entry.key
          and (
            jsonb_typeof(entry.value) <> 'string'
            or char_length(entry.value #>> '{}') > (spell_limits ->> entry.key)::integer
          )
        then
          return false;
        end if;
      end loop;
    end loop;
  end if;

  if p_sheet ? 'features' and jsonb_typeof(p_sheet -> 'features') <> 'string' then
    return false;
  end if;
  if p_sheet ? 'spells' and jsonb_typeof(p_sheet -> 'spells') <> 'string' then
    return false;
  end if;
  if p_sheet ? 'notes' and jsonb_typeof(p_sheet -> 'notes') <> 'string' then
    return false;
  end if;
  if p_sheet ? 'alignment' and jsonb_typeof(p_sheet -> 'alignment') <> 'string' then
    return false;
  end if;

  if p_sheet ? 'experience' and jsonb_typeof(p_sheet -> 'experience') <> 'null' then
    if jsonb_typeof(p_sheet -> 'experience') <> 'number'
      or (p_sheet ->> 'experience')::numeric <> trunc((p_sheet ->> 'experience')::numeric)
      or (p_sheet ->> 'experience')::numeric not between 0 and 1000000
    then
      return false;
    end if;
  end if;

  return true;
end;
$$;

-- 2. The spells cast into spent slots, per level: an object keyed '1' to '9', each a list (up
--    to 99) of spell names of 1 to 80 characters, oldest first. Names are copied when cast, so
--    renaming or removing a spell keeps what was cast. `spell_slots_used` stays the count; a level
--    never lists more names than slots spent there (the trigger below trims), and spent slots
--    beyond the names were used without naming a spell.
alter table public.character_sheets
  add column spell_slot_casts jsonb not null default '{}'::jsonb,
  add constraint character_sheets_spell_slot_casts_check check (
    jsonb_typeof(spell_slot_casts) = 'object'
    and not jsonb_path_exists(
      spell_slot_casts,
      '$.keyvalue() ? (!(@.key like_regex "^[1-9]$" && @.value.type() == "array" && @.value.size() <= 99))'
    )
    and not jsonb_path_exists(
      spell_slot_casts,
      '$.*[*] ? (!(@.type() == "string" && @ like_regex "^.{1,80}$"))'
    )
  );

grant update (spell_slot_casts) on table public.character_sheets to authenticated;

-- 3. The clamp trigger also trims the cast names at each level to the slots spent there (after
--    the spent counts are clamped to the sheet’s maximum): the oldest names stay, the newest go.
--    Levels with no names drop out. Entries of the wrong shape are
--    left as they are, so the CHECK constraints reject them with their own errors.
create or replace function private.clamp_spell_slots_used()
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

  if jsonb_typeof(new.spell_slot_casts) <> 'object' then
    return new;
  end if;

  new.spell_slot_casts := coalesce(
    (
      select jsonb_object_agg(casts.key, casts.value)
      from (
        select
          entry.key,
          case
            when entry.key ~ '^[1-9]$' and jsonb_typeof(entry.value) = 'array' then
              coalesce(
                (
                  select jsonb_agg(name.value order by name.ordinality)
                  from jsonb_array_elements(entry.value) with ordinality as name(value, ordinality)
                  where name.ordinality <= case
                    when jsonb_typeof(new.spell_slots_used -> entry.key) = 'number'
                      then (new.spell_slots_used ->> entry.key)::numeric
                    else 0
                  end
                ),
                '[]'::jsonb
              )
            else entry.value
          end as value
        from jsonb_each(new.spell_slot_casts) as entry
      ) as casts
      where jsonb_typeof(casts.value) <> 'array' or jsonb_array_length(casts.value) > 0
    ),
    '{}'::jsonb
  );

  return new;
end;
$$;

commit;
