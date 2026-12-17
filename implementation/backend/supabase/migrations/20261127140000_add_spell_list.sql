begin;

-- Structured spells. `spell_list` joins the sheet body next to the free-text `spells`, which is
-- kept as it is (spell notes). Each entry has a unique id, a name, a level (0 is a cantrip, up
-- to 9), a few short text fields (casting time, range, components, duration, school, damage
-- dice, description), and the concentration and ritual flags. No column or grant changes: the
-- body is saved with the rest of the sheet, under the same checks and 64 KiB limit.
--
-- Same signature and grants (create or replace keeps both). Stored sheets have no such key, so
-- they stay valid.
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
    'damage', 'description', 'concentration', 'ritual'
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
        if entry.key in ('concentration', 'ritual') and jsonb_typeof(entry.value) <> 'boolean' then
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

commit;
