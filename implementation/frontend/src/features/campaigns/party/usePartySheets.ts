import { useQueries } from '@tanstack/react-query'
import { characterSheetOptions } from '../../characters/characterQueries'
import type { CharacterSummary } from '../../characters/characterTypes'
import type { MusterEntry } from './partyMuster'

/** Whether this member may read the sheet: their own, or one shared with the campaign. */
export function canReadSheet(character: CharacterSummary, userId: string) {
  return character.owner_id === userId || character.sheet_visibility === 'campaign'
}

/**
 * The party's sheets, through the same cached queries the sheet view and live updates use, so a
 * player's HP change on their sheet shows here without a refetch of its own. Private sheets are
 * never asked for; they, and any sheet that fails to load, count as unknown.
 */
export function usePartySheets(party: readonly CharacterSummary[], userId: string) {
  const results = useQueries({
    queries: party.map((character) => ({
      ...characterSheetOptions(character.id, userId),
      enabled: canReadSheet(character, userId),
    })),
  })
  const readable = (index: number) => canReadSheet(party[index], userId)
  const entries: MusterEntry[] = party.map((character, index) => ({
    character,
    // A failed read keeps the last sheet it had, if any, rather than dropping to unknown.
    sheet: readable(index) ? (results[index]?.data ?? null) : null,
  }))
  const reading = results.some((result, index) => readable(index) && result.isPending)
  const failed = results.filter(
    (result, index) => readable(index) && result.isError && result.data === undefined,
  )
  return {
    entries,
    reading,
    /** Readable sheets that could not be loaded at all. */
    failedCount: failed.length,
    retry: () => {
      for (const result of failed) void result.refetch()
    },
  }
}
