import { describe, expect, it } from 'vitest'
import { documentFormats, npcPackVersion } from '../characters/importText'
import {
  alreadyLogged,
  maxNpcsPerImport,
  npcImportPrompt,
  npcRequestMarker,
  parseNpcImport,
} from './npcImport'
import { npcLimits } from './npcValidation'

const envelope = { format: documentFormats.npcs, version: npcPackVersion }
const doc = (npcs: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ ...envelope, npcs, ...extra })

describe('parseNpcImport', () => {
  it('reads NPCs, trimming the short fields and normalizing line endings', () => {
    const result = parseNpcImport(
      '```json\n' +
        doc([
          { name: '  Brenna  ', role: 'Innkeeper ', location: 'Stag', body: 'a\r\nb' },
          { name: 'Old Tam' },
        ]) +
        '\n```',
    )
    expect(result).toEqual({
      kind: 'parsed',
      npcs: [
        { name: 'Brenna', role: 'Innkeeper', location: 'Stag', body: 'a\nb' },
        { name: 'Old Tam', role: '', location: '', body: '' },
      ],
      issues: [],
      ignored: [],
    })
  })

  it('treats null optional fields as empty', () => {
    const result = parseNpcImport(doc([{ name: 'Tam', role: null, location: null, body: null }]))
    expect(result).toMatchObject({ kind: 'parsed', issues: [] })
  })

  it('lists keys outside the format and leaves them out', () => {
    const result = parseNpcImport(doc([{ name: 'Tam', id: 'x', level: 3 }], { extra: true }))
    expect(result).toMatchObject({
      kind: 'parsed',
      npcs: [{ name: 'Tam' }],
      ignored: ['extra', 'npcs[0].id', 'npcs[0].level'],
    })
  })

  it('refuses invalid JSON, other formats, and other versions', () => {
    expect(parseNpcImport('{nope')).toMatchObject({ kind: 'rejected' })
    expect(
      parseNpcImport(JSON.stringify({ format: documentFormats.crafting, version: 1 })),
    ).toEqual({
      kind: 'rejected',
      message: expect.stringContaining('crafting pack'),
    })
    expect(parseNpcImport(JSON.stringify({ ...envelope, version: 2, npcs: [] }))).toEqual({
      kind: 'rejected',
      message: expect.stringContaining('NPC prompt'),
    })
  })

  it('reports each bad field by path and imports nothing', () => {
    const result = parseNpcImport(
      doc([
        { name: '' },
        { name: 'Ok', role: 'x'.repeat(npcLimits.role + 1) },
        { name: 'Ok', location: 7 },
        { name: 'Two\nlines' },
        'not an object',
        { name: 'Fine' },
      ]),
    )
    expect(result.kind).toBe('parsed')
    if (result.kind !== 'parsed') return
    expect(result.npcs).toEqual([])
    expect(result.issues.map((issue) => issue.path)).toEqual([
      'npcs[0].name',
      'npcs[1].role',
      'npcs[2].location',
      'npcs[3].name',
      'npcs[4]',
    ])
  })

  it('needs a non-empty list within the per-import limit', () => {
    const paths = (text: string) => {
      const result = parseNpcImport(text)
      return result.kind === 'parsed' ? result.issues.map((issue) => issue.message) : []
    }
    expect(paths(doc('Tam'))).toEqual(['Give a list of NPCs.'])
    expect(paths(doc([]))).toEqual(['The list has no NPCs.'])
    const many = Array.from({ length: maxNpcsPerImport + 1 }, (_, i) => ({ name: `N${i}` }))
    expect(paths(doc(many))[0]).toContain(`at most ${maxNpcsPerImport}`)
    const most = Array.from({ length: maxNpcsPerImport }, (_, i) => ({ name: `N${i}` }))
    expect(parseNpcImport(doc(most))).toMatchObject({ issues: [] })
  })

  it('accepts a body at the limit and refuses one past it', () => {
    const at = parseNpcImport(doc([{ name: 'Tam', body: 'x'.repeat(npcLimits.body) }]))
    const past = parseNpcImport(doc([{ name: 'Tam', body: 'x'.repeat(npcLimits.body + 1) }]))
    expect(at).toMatchObject({ issues: [] })
    expect(past).toMatchObject({ issues: [{ path: 'npcs[0].body' }] })
  })
})

describe('npcImportPrompt', () => {
  const prompt = npcImportPrompt()

  it('states the limits the parser enforces and ends at the marker', () => {
    expect(prompt).toContain(`1 to ${maxNpcsPerImport} NPCs`)
    expect(prompt).toContain(`1 to ${npcLimits.name} characters`)
    expect(prompt).toContain(`${npcLimits.body.toLocaleString('en-US')} characters at most`)
    expect(prompt.trimEnd().endsWith(npcRequestMarker)).toBe(true)
  })

  it('shows an example the parser accepts', () => {
    const example = /\{\n {2}"format"[\s\S]*?\n\}/.exec(prompt)![0]
    const result = parseNpcImport(example)
    expect(result).toMatchObject({ kind: 'parsed', issues: [], ignored: [] })
    expect(result.kind === 'parsed' && result.npcs.length).toBe(2)
  })
})

describe('alreadyLogged', () => {
  it('finds names already in the log, ignoring case and outer spaces', () => {
    expect(
      alreadyLogged([{ name: 'Brenna' }, { name: 'Tam' }], [{ name: ' brenna ' }, { name: 'X' }]),
    ).toEqual(['Brenna'])
  })
})
