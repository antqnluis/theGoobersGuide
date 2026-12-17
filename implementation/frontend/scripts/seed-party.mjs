// Fills the LOCAL "Spellcaster Test Camp" with a full party, so the Bedroll circle can be tried
// by hand: five more players join through the real invite flow, each bringing one character in
// a different state (wounded with temporary HP, bloodied, down, a hale caster, a private sheet).
// Run seed-spellcaster.mjs first; it makes the camp and its owner, Mira Vale.
//
//   node scripts/seed-party.mjs
//
// Safe to re-run: accounts sign in when they exist, membership and characters are reused, and
// vitals, slots, and coin are reset to the values below. Local development values only; it
// refuses to run against anything but a localhost URL.
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const owner = { email: 'mira.wizard@example.test', password: 'local-dev-spellcaster-1' }
const campaignName = 'Spellcaster Test Camp'
const password = 'local-dev-party-1'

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

const client = () =>
  createClient(url, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

const orThrow = ({ data, error }) => {
  if (error) throw error
  return data
}

/** A signed-in client for the account, signing it up first when it does not exist. */
async function signIn(email, accountPassword, username) {
  const supabase = client()
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: accountPassword,
  })
  if (!error) return { supabase, userId: data.user.id }
  if (!username) throw error
  const created = orThrow(
    await supabase.auth.signUp({
      email,
      password: accountPassword,
      options: { data: { username } },
    }),
  )
  return { supabase, userId: created.user.id }
}

const dm = await signIn(owner.email, owner.password)
const campaign = orThrow(
  await dm.supabase
    .from('campaigns')
    .select('id')
    .eq('name', campaignName)
    .eq('owner_id', dm.userId),
)[0]
if (!campaign) throw new Error(`No "${campaignName}" yet: run scripts/seed-spellcaster.mjs first.`)

const base = {
  version: 1,
  saving_throws: [],
  skills: {},
  attacks: [],
  features: '',
  spells: '',
  spell_list: [],
  spell_slots: {},
  notes: '',
  alignment: '',
  experience: null,
}

const attack = (name, bonus, damage, notes = '') => ({
  id: randomUUID(),
  name,
  bonus,
  damage,
  notes,
})

const spell = (name, level, fields = {}) => ({
  id: randomUUID(),
  name,
  level,
  casting_time: '1 action',
  range: '',
  components: 'V, S',
  duration: 'Instantaneous',
  school: '',
  damage: '',
  description: '',
  concentration: false,
  ritual: false,
  ...fields,
})

const players = [
  {
    username: 'thorne_ashby',
    email: 'thorne.ashby@example.test',
    details: {
      name: 'Thorne Ashby',
      species: 'Human',
      class_name: 'Fighter',
      subclass: 'Champion',
      background: 'Soldier',
      level: 5,
    },
    visibility: 'campaign',
    body: {
      ...base,
      abilities: { str: 17, dex: 12, con: 16, int: 10, wis: 12, cha: 11 },
      saving_throws: ['str', 'con'],
      skills: { athletics: 'proficient', intimidation: 'proficient', perception: 'proficient' },
      attacks: [
        attack('Longsword', '+6', '1d8+3 slashing'),
        attack('Heavy crossbow', '+4', '1d10+1 piercing'),
      ],
      features: 'Second Wind. Action Surge. Improved Critical (19–20).',
      alignment: 'Lawful good',
      experience: 6500,
    },
    // Wounded, with temporary hit points from a Second Wind gone right.
    vitals: {
      max_hp: 44,
      current_hp: 31,
      temp_hp: 5,
      armor_class: 18,
      speed: 30,
      spell_slots_used: {},
    },
    purse: { gp: 85, sp: 12, cp: 0 },
  },
  {
    username: 'pip_underbough',
    email: 'pip.underbough@example.test',
    details: {
      name: 'Pip Underbough',
      species: 'Halfling',
      class_name: 'Rogue',
      subclass: 'Thief',
      background: 'Urchin',
      level: 4,
    },
    visibility: 'campaign',
    body: {
      ...base,
      abilities: { str: 8, dex: 18, con: 12, int: 13, wis: 14, cha: 12 },
      saving_throws: ['dex', 'int'],
      skills: {
        perception: 'expertise',
        stealth: 'expertise',
        sleight_of_hand: 'proficient',
        acrobatics: 'proficient',
      },
      attacks: [
        attack('Shortsword', '+6', '1d6+4 piercing'),
        attack('Shortbow', '+6', '1d6+4 piercing'),
      ],
      features: 'Sneak Attack (2d6). Cunning Action. Fast Hands.',
      alignment: 'Chaotic good',
      experience: 2900,
    },
    // Bloodied: took the brunt of the ambush.
    vitals: {
      max_hp: 27,
      current_hp: 9,
      temp_hp: 0,
      armor_class: 15,
      speed: 25,
      spell_slots_used: {},
    },
    purse: { gp: 212, sp: 40, cp: 75 },
  },
  {
    username: 'brother_cael',
    email: 'brother.cael@example.test',
    details: {
      name: 'Brother Cael',
      species: 'Dwarf',
      class_name: 'Cleric',
      subclass: 'Life Domain',
      background: 'Acolyte',
      level: 5,
    },
    visibility: 'campaign',
    body: {
      ...base,
      abilities: { str: 14, dex: 8, con: 15, int: 10, wis: 16, cha: 12 },
      saving_throws: ['wis', 'cha'],
      skills: { medicine: 'proficient', religion: 'proficient', perception: 'proficient' },
      attacks: [attack('Warhammer', '+5', '1d8+2 bludgeoning')],
      features: 'Channel Divinity: Preserve Life. Disciple of Life.',
      spell_slots: { 1: 4, 2: 3, 3: 2 },
      spell_list: [
        spell('Sacred Flame', 0, { range: '60 ft.', school: 'Evocation', damage: '2d8 radiant' }),
        spell('Cure Wounds', 1, { range: 'Touch', school: 'Abjuration', damage: '1d8+3' }),
        spell('Spiritual Weapon', 2, {
          casting_time: '1 bonus action',
          range: '60 ft.',
          school: 'Evocation',
          damage: '1d8+3 force',
        }),
        spell('Revivify', 3, { range: 'Touch', components: 'V, S, M', school: 'Necromancy' }),
      ],
      alignment: 'Lawful good',
      experience: 6500,
    },
    // Down: spent everything keeping the others standing.
    vitals: {
      max_hp: 38,
      current_hp: 0,
      temp_hp: 0,
      armor_class: 18,
      speed: 25,
      spell_slots_used: { 1: 4, 2: 2, 3: 1 },
    },
    purse: { gp: 40, sp: 0, cp: 0 },
  },
  {
    username: 'wren_hollowmere',
    email: 'wren.hollowmere@example.test',
    details: {
      name: 'Wren Hollowmere',
      species: 'Half-Elf',
      class_name: 'Bard',
      subclass: 'College of Lore',
      background: 'Entertainer',
      level: 4,
    },
    visibility: 'campaign',
    body: {
      ...base,
      abilities: { str: 10, dex: 14, con: 12, int: 12, wis: 10, cha: 17 },
      saving_throws: ['dex', 'cha'],
      skills: { performance: 'expertise', persuasion: 'proficient', insight: 'proficient' },
      attacks: [attack('Rapier', '+4', '1d8+2 piercing')],
      features: 'Bardic Inspiration (d6). Jack of All Trades. Cutting Words.',
      spell_slots: { 1: 4, 2: 3 },
      spell_list: [
        spell('Vicious Mockery', 0, {
          range: '60 ft.',
          school: 'Enchantment',
          damage: '1d4 psychic',
        }),
        spell('Healing Word', 1, {
          casting_time: '1 bonus action',
          range: '60 ft.',
          school: 'Evocation',
          damage: '1d4+3',
        }),
        spell('Shatter', 2, { range: '60 ft.', school: 'Evocation', damage: '3d8 thunder' }),
      ],
      alignment: 'Neutral good',
      experience: 2700,
    },
    // Hale, with a couple of slots spent.
    vitals: {
      max_hp: 25,
      current_hp: 25,
      temp_hp: 0,
      armor_class: 14,
      speed: 30,
      spell_slots_used: { 1: 2 },
    },
    purse: { gp: 33, sp: 8, cp: 4 },
  },
  {
    username: 'grishna_vok',
    email: 'grishna.vok@example.test',
    details: {
      name: 'Grishna Vok',
      species: 'Half-Orc',
      class_name: 'Barbarian',
      subclass: 'Path of the Totem Warrior',
      background: 'Outlander',
      level: 5,
    },
    // Keeps her sheet to herself: the board counts her but never her numbers.
    visibility: 'private',
    body: {
      ...base,
      abilities: { str: 18, dex: 14, con: 16, int: 8, wis: 12, cha: 8 },
      saving_throws: ['str', 'con'],
      skills: { athletics: 'proficient', survival: 'proficient' },
      attacks: [attack('Greataxe', '+7', '1d12+4 slashing')],
      features: 'Rage. Reckless Attack. Danger Sense. Extra Attack.',
      alignment: 'Chaotic neutral',
      experience: 6500,
    },
    vitals: {
      max_hp: 55,
      current_hp: 48,
      temp_hp: 0,
      armor_class: 14,
      speed: 40,
      spell_slots_used: {},
    },
    purse: { gp: 17, sp: 0, cp: 0 },
  },
]

for (const player of players) {
  const { supabase, userId } = await signIn(player.email, password, player.username)

  // Membership: the owner invites, the player accepts.
  const member = orThrow(
    await supabase
      .from('campaign_members')
      .select('profile_id')
      .eq('campaign_id', campaign.id)
      .eq('profile_id', userId),
  )[0]
  if (!member) {
    const { error } = await dm.supabase.rpc('send_campaign_invitation', {
      p_campaign_id: campaign.id,
      p_username: player.username,
    })
    // An invitation left from an earlier run is fine; it is accepted below.
    if (error && !/already|pending|exists/i.test(error.message)) throw error
    const invitations = orThrow(await supabase.rpc('list_my_campaign_invitations'))
    const invitation = invitations.find((row) => row.campaign_name === campaignName)
    if (!invitation) throw new Error(`${player.username} has no invitation to accept.`)
    orThrow(
      await supabase.rpc('respond_to_campaign_invitation', {
        p_invitation_id: invitation.id,
        p_accept: true,
      }),
    )
  }

  // Character, in the party.
  const existing = orThrow(
    await supabase
      .from('characters')
      .select('id')
      .eq('campaign_id', campaign.id)
      .eq('owner_id', userId)
      .eq('name', player.details.name),
  )[0]
  const characterId =
    existing?.id ??
    orThrow(
      await supabase.rpc('create_character', {
        p_campaign_id: campaign.id,
        p_name: player.details.name,
        p_species: player.details.species,
        p_class_name: player.details.class_name,
        p_subclass: player.details.subclass,
        p_background: player.details.background,
        p_level: player.details.level,
        p_in_party: true,
      }),
    )
  if (existing) {
    orThrow(
      await supabase.rpc('set_character_in_party', {
        p_character_id: characterId,
        p_in_party: true,
      }),
    )
  }
  orThrow(
    await supabase
      .from('characters')
      .update({ sheet_visibility: player.visibility })
      .eq('id', characterId)
      .select('id')
      .single(),
  )

  // Sheet and vitals.
  const sheet = orThrow(
    await supabase
      .from('character_sheets')
      .update({ ...player.vitals, sheet: player.body })
      .eq('character_id', characterId)
      .select('cp,sp,gp')
      .single(),
  )

  // Coin goes through the ledger RPC, so move the purse to the target by the difference.
  const deltas = {
    p_cp: player.purse.cp - sheet.cp,
    p_sp: player.purse.sp - sheet.sp,
    p_gp: player.purse.gp - sheet.gp,
  }
  if (deltas.p_cp || deltas.p_sp || deltas.p_gp) {
    orThrow(
      await supabase.rpc('adjust_character_currency', { p_character_id: characterId, ...deltas }),
    )
  }

  console.log(`  ${player.details.name} (${player.username}) is on a bedroll.`)
}

console.log(`Seeded ${campaignName} with ${players.length} more adventurers.`)
console.log(`Each player signs in with their username; the password is in this file.`)
