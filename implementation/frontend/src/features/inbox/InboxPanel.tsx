import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import {
  campaignInvitationError,
  respondToCampaignInvitation,
} from '../campaigns/campaignInvitations'
import { campaignListOptions } from '../campaigns/campaignQueries'
import { galaxyPlanetsOptions } from '../campaigns/galaxyPlanets'
import { groupByDay } from './inboxDays'
import { activityRoute, activitySentence, isRequestKind } from './inboxKinds'
import { activityOptions, inboxKey, needsYouOptions } from './inboxQueries'
import { markAllNotificationsRead, markNotificationsRead } from './inboxService'
import type { ActivityItem, NeedsYouItem } from './inboxTypes'
import './inbox.css'

/** Inside one campaign's Notice board the campaign is already known, so its name is left out. */
function needsYouSentence(item: NeedsYouItem, scoped: boolean) {
  const inCampaign = scoped ? '' : ` in ${item.campaign_name}`
  switch (item.type) {
    case 'campaign_invitation':
      return `${item.actor_name ?? 'The campaign owner'} invited you to ${item.campaign_name}`
    case 'adventure_invitation':
      return `You are invited to the adventure “${item.title}”${inCampaign}`
    case 'adventure_approval':
      return `A new participant in “${item.title}”${inCampaign} needs your approval`
    case 'adventure_share':
      return `Sharing “${item.title}”${inCampaign} with the party needs your consent`
  }
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/**
 * The inbox: "Needs you" (requests, read live so one disappears the moment it is answered) over
 * "What happened" (activity, newest first). `campaignId` null shows everything; an id shows that
 * campaign only, for the camp's notice board.
 */
export function InboxPanel({
  userId,
  campaignId,
  onNavigate,
}: {
  userId: string
  campaignId: string | null
  onNavigate?: () => void
}) {
  const queryClient = useQueryClient()
  const needs = useQuery(needsYouOptions(userId, campaignId))
  const activity = useInfiniteQuery(activityOptions(userId, campaignId))
  const requests = needs.data ?? []
  // A request that is still waiting is already shown above; its activity row is history only once
  // it has been answered.
  const waiting = new Set(requests.map((request) => request.id))
  const items = (activity.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item) => !(isRequestKind(item.kind) && item.subject_id && waiting.has(item.subject_id)),
  )
  const unread = items.filter((item) => !item.read_at)
  const refresh = () => queryClient.invalidateQueries({ queryKey: inboxKey(userId) })

  const markOne = useMutation({
    mutationFn: (id: string) => markNotificationsRead([id]),
    onSettled: refresh,
  })
  const markAll = useMutation({
    mutationFn: () => markAllNotificationsRead(campaignId),
    onSettled: refresh,
  })
  const respond = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      respondToCampaignInvitation(id, accept),
    onSettled: async (_data, _error, { accept }) => {
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: ['campaigns', 'invitations'] }),
        accept && queryClient.invalidateQueries({ queryKey: campaignListOptions(userId).queryKey }),
        accept &&
          queryClient.invalidateQueries({ queryKey: galaxyPlanetsOptions(userId).queryKey }),
      ])
    },
  })

  const pending = needs.isPending || activity.isPending
  const failed = needs.isError || activity.isError

  function open(item: ActivityItem) {
    if (!item.read_at) markOne.mutate(item.id)
    onNavigate?.()
  }

  return (
    <div className="inbox-panel">
      {pending && (
        <p className="inbox-message" role="status">
          Loading your inbox…
        </p>
      )}
      {failed && (
        <div className="inbox-message" role="alert">
          <p>Your inbox could not be loaded.</p>
          <button
            className="inbox-action"
            onClick={() => {
              void needs.refetch()
              void activity.refetch()
            }}
            type="button"
          >
            Try again
          </button>
        </div>
      )}

      {!pending && !failed && requests.length === 0 && items.length === 0 && (
        <p className="inbox-message">Nothing new since you were last here.</p>
      )}

      {requests.length > 0 && (
        <section aria-labelledby="inbox-needs-you">
          <h3 className="inbox-heading" id="inbox-needs-you">
            Needs you <span className="inbox-count">{requests.length}</span>
          </h3>
          {respond.isError && (
            <p className="inbox-error" role="alert">
              {campaignInvitationError(
                respond.error,
                "We couldn't respond to this invitation. Try again.",
              )}
            </p>
          )}
          <ul className="inbox-list inbox-list--requests">
            {requests.map((request) => (
              <li className="inbox-request" key={`${request.type}:${request.id}`}>
                <p className="inbox-sentence">{needsYouSentence(request, campaignId !== null)}</p>
                {request.type === 'campaign_invitation' ? (
                  <div className="inbox-actions">
                    {([true, false] as const).map((accept) => (
                      <button
                        aria-disabled={respond.isPending}
                        aria-label={`${accept ? 'Accept' : 'Decline'} invitation to ${request.campaign_name}`}
                        className={accept ? 'inbox-action inbox-action--primary' : 'inbox-action'}
                        key={String(accept)}
                        onClick={() => {
                          if (!respond.isPending) respond.mutate({ id: request.id, accept })
                        }}
                        type="button"
                      >
                        {accept ? 'Accept' : 'Decline'}
                      </button>
                    ))}
                  </div>
                ) : (
                  request.campaign_id && (
                    <div className="inbox-actions">
                      <Link
                        className="inbox-action inbox-action--primary"
                        onClick={onNavigate}
                        to={`/app/campaigns/${request.campaign_id}?place=adventures`}
                      >
                        Open Adventures
                        <span className="visually-hidden"> in {request.campaign_name}</span>
                      </Link>
                    </div>
                  )
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {items.length > 0 && (
        <section aria-labelledby="inbox-happened">
          <div className="inbox-heading-row">
            <h3 className="inbox-heading" id="inbox-happened">
              What happened
            </h3>
            {unread.length > 0 && (
              <button
                className="inbox-action"
                disabled={markAll.isPending}
                onClick={() => markAll.mutate()}
                type="button"
              >
                Mark all read
              </button>
            )}
          </div>
          {(markOne.isError || markAll.isError) && (
            <p className="inbox-error" role="alert">
              We couldn&apos;t mark that as read. Try again.
            </p>
          )}
          {groupByDay(items).map((group) => (
            <div key={group.label}>
              <h4 className="inbox-day">{group.label}</h4>
              <ul className="inbox-list">
                {group.items.map((item) => {
                  const route = activityRoute(item)
                  const sentence = activitySentence(item)
                  return (
                    <li className="inbox-item" data-unread={!item.read_at} key={item.id}>
                      <span aria-hidden="true" className="inbox-dot" />
                      <div className="inbox-body">
                        {route ? (
                          <Link className="inbox-sentence" onClick={() => open(item)} to={route}>
                            {!item.read_at && <span className="visually-hidden">Unread: </span>}
                            {sentence}
                          </Link>
                        ) : (
                          <p className="inbox-sentence">
                            {!item.read_at && <span className="visually-hidden">Unread: </span>}
                            {sentence}
                          </p>
                        )}
                        <p className="inbox-meta">
                          <time dateTime={item.created_at}>{timeOf(item.created_at)}</time>
                          {!item.read_at && (
                            <button
                              aria-label={`Mark as read: ${sentence}`}
                              className="inbox-action inbox-action--quiet"
                              onClick={() => markOne.mutate(item.id)}
                              type="button"
                            >
                              Mark read
                            </button>
                          )}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
          {activity.hasNextPage && (
            <button
              className="inbox-action inbox-action--wide"
              disabled={activity.isFetchingNextPage}
              onClick={() => void activity.fetchNextPage()}
              type="button"
            >
              {activity.isFetchingNextPage ? 'Loading…' : 'Show older'}
            </button>
          )}
        </section>
      )}
    </div>
  )
}
