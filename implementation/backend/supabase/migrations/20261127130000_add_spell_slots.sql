begin;

-- Spell slots. The most slots a character has per spell level is part of the sheet body
-- (`spell_slots`, edited with the sheet). The slots spent change mid-session, so, like current HP,
-- they are a column that the owner updates on its own (`spell_slots_used`) and never go through
-- the body's optimistic save. Both are keyed by spell level, '1' to '9'.

-- 1. The body accepts `spell_slots`. Same signature and grants (create or replace keeps both);
-- only the key list and the new block differ. Stored sheets have no such key, so they stay valid.
create or replace function private.character_sheet_is_valid(p_sheet jsonb)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  top_keys constant text[] := array[
    'version', 'abilities', 'saving_throws', 'skills', 'attacks',
    'features', 'spells', 'spell_slots', 'notes', 'alignment', 'experience'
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

-- 2. Slots spent, per level.
alter table public.character_sheets
  add column spell_slots_used jsonb not null default '{}'::jsonb,
  add constraint character_sheets_spell_slots_used_check check (
    jsonb_typeof(spell_slots_used) = 'object'
    and not jsonb_path_exists(
      spell_slots_used,
      '$.keyvalue() ? (!(@.key like_regex "^[1-9]$" && @.value.type() == "number" && @.value >= 0 && @.value <= 99 && @.value == @.value.floor()))'
    )
  );

grant update (spell_slots_used) on table public.character_sheets to authenticated;

commit;
