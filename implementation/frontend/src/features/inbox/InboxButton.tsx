import { useEffect, useRef, useState } from 'react'
import { InboxPanel } from './InboxPanel'
import { totalInbox } from './inboxQueries'
import { useInboxCounts } from './useInbox'
import './inbox.css'

/** The header's inbox: a badge with what is waiting, opening the all-campaigns inbox. */
export function InboxButton({ userId }: { userId: string }) {
  const [expanded, setExpanded] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const counts = useInboxCounts(userId)
  const total = totalInbox(counts.data)

  useEffect(() => {
    if (!expanded) return
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setExpanded(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [expanded])

  return (
    <div
      className="inbox-button"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.stopPropagation()
          setExpanded(false)
          trigger.current?.focus()
        }
      }}
      ref={root}
    >
      <button
        aria-controls="inbox-popover"
        aria-expanded={expanded}
        aria-label={total > 0 ? `Inbox, ${total} new` : 'Inbox'}
        className="auth-button auth-button--secondary inbox-trigger"
        onClick={() => setExpanded((open) => !open)}
        ref={trigger}
        type="button"
      >
        Inbox
        {total > 0 && (
          <span aria-hidden="true" className="inbox-badge">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </button>
      {expanded && (
        <div aria-label="Inbox" className="inbox-popover" id="inbox-popover" role="region">
          <InboxPanel campaignId={null} onNavigate={() => setExpanded(false)} userId={userId} />
        </div>
      )}
    </div>
  )
}
