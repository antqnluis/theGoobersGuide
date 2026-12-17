// Seeds the LOCAL Supabase stack with a spellcaster account, so the sheet's tabs and the
// spell page can be tried by hand. Safe to re-run: it signs in if the account exists and
// reuses the campaign and characters it made before.
//
//   node scripts/seed-spellcaster.mjs
//
// Local development values only; refuses to run against anything but a localhost URL.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const account = {
  username: 'mira_wizard',
  email: 'mira.wizard@example.test',
  password: 'local-dev-spellcaster-1',
}
const campaignName = 'Spellcaster Test Camp'

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line.includes('=') && !line.startsWith('#'))
    .map((line) => {
      const at = line.indexOf('=')
      return [line.slice(0, at).trim(), line.slice(at + 1).trim()]
    }),
)
const url = env.VITE_SUPABASE_URL
if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
  throw new Error(`Refusing to seed ${url}: this script is for the local stack only.`)
}
const supabase = createClient(url, env.VITE_SUPABASE_PUBLISHABLE_KEY)

const orThrow = ({ data, error }) => {
  if (error) throw error
  return data
}

// Account: sign in, or sign up when it does not exist yet.
let { data: session, error } = await supabase.auth.signInWithPassword({
  email: account.email,
  password: account.password,
})
if (error) {
  const created = orThrow(
    await supabase.auth.signUp({
      email: account.email,
      password: account.password,
      options: { data: { username: account.username } },
    }),
  )
  session = created
}
const userId = session.user.id

// Campaign.
let campaign = orThrow(
  await supabase.from('campaigns').select('id').eq('name', campaignName).eq('owner_id', userId),
)[0]
if (!campaign) {
  campaign = orThrow(
    await supabase
      .from('campaigns')
      .insert({
        name: campaignName,
        description: 'Seeded for trying the sheet tabs and spell page.',
      })
      .select('id')
      .single(),
  )
}

async function character(details, body, vitals) {
  const existing = orThrow(
    await supabase
      .from('characters')
      .select('id')
      .eq('campaign_id', campaign.id)
      .eq('owner_id', userId)
      .eq('name', details.name),
  )[0]
  const id =
    existing?.id ??
    orThrow(
      await supabase.rpc('create_character', {
        p_campaign_id: campaign.id,
        p_name: details.name,
        p_species: details.species,
        p_class_name: details.class_name,
        p_subclass: details.subclass,
        p_background: details.background,
        p_level: details.level,
        p_in_party: true,
      }),
    )
  orThrow(
    await supabase
      .from('character_sheets')
      .update({ ...vitals, sheet: body })
      .eq('character_id', id)
      .select('character_id')
      .single(),
  )
  return id
}

const spell = (name, level, fields = {}) => ({
  id: randomUUID(),
  name,
  level,
  casting_time: '',
  range: '',
  components: '',
  duration: '',
  school: '',
  damage: '',
  description: '',
  concentration: false,
  ritual: false,
  ...fields,
})

const base = { version: 1, saving_throws: [], skills: {}, attacks: [], notes: '', alignment: '' }

await character(
  {
    name: 'Mira Vale',
    species: 'Elf',
    class_name: 'Wizard',
    subclass: 'School of Evocation',
    background: 'Sage',
    level: 5,
  },
  {
    ...base,
    abilities: { str: 8, dex: 14, con: 14, int: 18, wis: 12, cha: 10 },
    saving_throws: ['int', 'wis'],
    skills: { arcana: 'expertise', history: 'proficient', investigation: 'proficient' },
    attacks: [
      {
        id: randomUUID(),
        name: 'Fire Bolt',
        bonus: '+7',
        damage: '2d10 fire',
        notes: 'Range 120 ft.',
      },
      {
        id: randomUUID(),
        name: 'Quarterstaff',
        bonus: '+1',
        damage: '1d6-1 bludgeoning',
        notes: '',
      },
    ],
    features:
      'Arcane Recovery: once per day on a short rest, regain slots up to 3 levels combined.\nSculpt Spells: allies in a Fireball are not harmed.',
    // Older-style notes, kept beside the list to show both.
    spells: [
      'Cantrips: Light, Prestidigitation',
      '2nd level: Scorching Ray (3 rays, 2d6 fire each)',
      '3rd level: Counterspell',
    ].join('\n'),
    spell_slots: { 1: 4, 2: 3, 3: 2 },
    spell_list: [
      spell('Fire Bolt', 0, {
        casting_time: '1 action',
        range: '120 ft.',
        components: 'V, S',
        duration: 'Instantaneous',
        school: 'Evocation',
        damage: '2d10 fire',
        description:
          'Hurl a mote of fire at a creature or object. On a hit it takes the damage and unattended flammable objects ignite.',
      }),
      spell('Mage Hand', 0, {
        casting_time: '1 action',
        range: '30 ft.',
        components: 'V, S',
        duration: '1 minute',
        school: 'Conjuration',
        description:
          'A spectral hand appears and can manipulate an object, open a door, or stow an item.',
      }),
      spell('Shield', 1, {
        casting_time: '1 reaction',
        range: 'Self',
        components: 'V, S',
        duration: '1 round',
        school: 'Abjuration',
        description:
          '+5 to AC until the start of your next turn, including against the triggering attack.',
      }),
      spell('Magic Missile', 1, {
        casting_time: '1 action',
        range: '120 ft.',
        components: 'V, S',
        duration: 'Instantaneous',
        school: 'Evocation',
        damage: '3d4+3 force',
        description: 'Three darts of force, each dealing 1d4+1, never miss.',
      }),
      spell('Detect Magic', 1, {
        casting_time: '1 action',
        range: 'Self',
        components: 'V, S',
        duration: '10 minutes',
        school: 'Divination',
        concentration: true,
        ritual: true,
        description: 'Sense magic within 30 feet and learn its school.',
      }),
      spell('Misty Step', 2, {
        casting_time: '1 bonus action',
        range: 'Self',
        components: 'V',
        duration: 'Instantaneous',
        school: 'Conjuration',
        description: 'Teleport up to 30 feet to an unoccupied space you can see.',
      }),
      spell('Fireball', 3, {
        casting_time: '1 action',
        range: '150 ft.',
        components: 'V, S, M',
        duration: 'Instantaneous',
        school: 'Evocation',
        damage: '8d6 fire',
        description:
          'A bright streak blossoms into an explosion of flame in a 20-foot radius. Dexterity save for half.',
      }),
    ],

    notes: 'Studies in the old tower. Keeps a spellbook with a cracked blue cover.',
    alignment: 'Neutral good',
    experience: 6500,
  },
  {
    max_hp: 28,
    current_hp: 28,
    temp_hp: 0,
    armor_class: 12,
    speed: 30,
    // One first-level and one second-level slot already spent, so the tracker shows a mix.
    spell_slots_used: { 1: 1, 2: 1 },
  },
)

console.log(`Seeded ${campaignName}: Mira Vale (Wizard, with spells).`)
console.log(
  `Sign in with username ${account.username} or email ${account.email}; the password is in this file.`,
)
