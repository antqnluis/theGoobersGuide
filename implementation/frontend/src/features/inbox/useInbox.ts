import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRealtimeChanges } from '../../lib/useRealtimeChanges'
import { inboxCountsOptions, inboxKey } from './inboxQueries'

/**
 * One Realtime channel per signed-in player, filtered to their own rows. A new row or a read mark
 * refetches the counts and any open inbox list; a rejoin refetches too, since changes made while the
 * channel was down are never replayed. Mounted once, by the app shell.
 */
export function useInboxLive(userId: string | undefined) {
  const queryClient = useQueryClient()
  const refresh = () => {
    if (userId) void queryClient.invalidateQueries({ queryKey: inboxKey(userId) })
  }
  return useRealtimeChanges({
    channel: `inbox:${userId ?? ''}`,
    scope: userId ?? '',
    subscriptions: [
      {
        table: 'notifications',
        event: 'INSERT',
        filter: `recipient_id=eq.${userId}`,
        onChange: refresh,
      },
      {
        table: 'notifications',
        event: 'UPDATE',
        filter: `recipient_id=eq.${userId}`,
        onChange: refresh,
      },
    ],
    onJoin: refresh,
  })
}

export function useInboxCounts(userId: string) {
  return useQuery(inboxCountsOptions(userId))
}
