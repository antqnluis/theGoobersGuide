import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { mutedCategoriesOptions } from './inboxQueries'
import { mutableCategories, setCategoryMuted, type MutableCategory } from './inboxService'
import './inbox.css'

const labels: Record<MutableCategory, string> = {
  campaign: 'Campaign and members',
  party: 'Party and characters',
  adventures: 'Adventures',
  notes: 'Notes and NPCs',
  crafting: 'Rests and crafting',
}

/**
 * Which kinds of news this campaign may leave on the Notice board. A muted kind is not written
 * at all, so it never counts toward the badge. Requests and removal notices cannot be muted.
 */
export function InboxPreferences({ userId, campaignId }: { userId: string; campaignId: string }) {
  const queryClient = useQueryClient()
  const options = mutedCategoriesOptions(userId, campaignId)
  const muted = useQuery(options)
  const toggle = useMutation({
    mutationFn: ({ category, mute }: { category: MutableCategory; mute: boolean }) =>
      setCategoryMuted(campaignId, category, mute),
    onSettled: () => queryClient.invalidateQueries({ queryKey: options.queryKey }),
  })

  return (
    <details className="inbox-preferences">
      <summary>Notice settings</summary>
      {muted.isPending && <p role="status">Loading your settings…</p>}
      {muted.isError && (
        <p role="alert">
          Your settings could not be loaded.{' '}
          <button className="inbox-action" onClick={() => void muted.refetch()} type="button">
            Try again
          </button>
        </p>
      )}
      {muted.isSuccess && (
        <fieldset>
          <legend>Tell me about</legend>
          {mutableCategories.map((category) => (
            <label className="inbox-preference" key={category}>
              <input
                checked={!muted.data.includes(category)}
                disabled={toggle.isPending}
                onChange={(event) => toggle.mutate({ category, mute: !event.target.checked })}
                type="checkbox"
              />
              {labels[category]}
            </label>
          ))}
          <p className="inbox-hint">
            Requests, and notices that you were removed or the owner changed, always arrive.
          </p>
        </fieldset>
      )}
      {toggle.isError && (
        <p className="inbox-error" role="alert">
          We couldn&apos;t save that. Try again.
        </p>
      )}
    </details>
  )
}
